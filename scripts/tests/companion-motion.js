'use strict';
// Motion outside the main window (docs/MOTION.md, POP, TRAY, DET and PHONE
// rows) in the real pages: what plays for a real change, and that a refresh,
// a reopening or reduced motion plays nothing. Each page's bridge (and for the
// phone page, the computer) is a stand-in. Run by test:attention-popup.
// With WB_SHOTS=<folder> it also saves a picture of each surface.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { nativeTheme } = require('electron');

const renderer = path.join(__dirname, '..', '..', 'renderer');
const shots = process.env.WB_SHOTS || '';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const PRELOAD = `
  window.__calls = { heights: [], decisions: 0 };
  if (location.protocol === 'http:') {
    const ready = new Promise(resolve => { window.__worker = () => resolve({ pushManager: { getSubscription: async () => null } }); });
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => ready });
    // The checks read Korean texts, whatever the language of the computer.
    Object.defineProperty(navigator, 'language', { get: () => 'ko-KR' });
    Notification.requestPermission = async () => 'denied';
  }
  window.__decide = { ok: true };
  if (location.pathname.endsWith('attention-popup.html')) window.attentionPopup = {
    ready: () => new Promise(resolve => { window.__ready = resolve; }),
    onRequest: callback => { window.__request = callback; }, onError: callback => { window.__error = callback; },
    resize: async ({ height }) => { window.__calls.heights.push(height); },
    decide: async () => { window.__calls.decisions += 1; return window.__decide; }, dismiss: async () => ({ ok: true }), openMain: async () => ({ ok: true }),
  };
  if (location.pathname.endsWith('tray-popover.html')) window.trayPopover = {
    ready: () => new Promise(() => {}), onState: callback => { window.__state = callback; }, onHidden: callback => { window.__hidden = callback; },
    resize: async height => { window.__calls.heights.push(height); }, openMain: async () => {}, quit: async () => {}, dismiss: async () => {},
  };
`;
// Notes each animation the page starts by itself (CSS transitions are not
// these). One cancelled and taken up on the element that replaced its own is the
// same fade going on, not noted again (phoneRedraws checks that it does go on).
const WATCH = `(() => {
  window.__played = [];
  const animate = Element.prototype.animate, latest = new Map();
  window.__left = [];
  window.__blocked = [];
  document.addEventListener('securitypolicyviolation', event => window.__blocked.push(event.violatedDirective));
  Element.prototype.animate = function (...args) {
    // A picture of what left: a layer of its own over the page.
    if (this.shadowRoot && this.inert) {
      window.__left.push([...this.shadowRoot.children].map(node => ({ text: node.textContent, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
      return animate.apply(this, args);
    }
    // A travelling highlight is checked by itself.
    if (args[1]?.pseudoElement) return animate.apply(this, args);
    // A request's words name its row (and an answer's bubble has none).
    const user = this.matches('.wb-chat-msg') && this.querySelector('.wb-chat-user-text')?.textContent;
    const name = args[0]?.[0]?.borderColor ? 'border'
      : this.dataset.surface || this.dataset.id || this.dataset.panel && 'panel:' + this.dataset.panel || this.id || (user && 'message:' + user) || String(this.className).split(' ')[0];
    const before = latest.get(name), goesOn = before && !before.node.isConnected && before.animation.cutShort;
    const animation = animate.apply(this, args);
    const cancel = animation.cancel.bind(animation);
    animation.cancel = () => { animation.cutShort = animation.playState === 'running'; cancel(); };
    latest.set(name, { node: this, animation });
    if (!goesOn) window.__played.push(name);
    return animation;
  };
})()`;

async function open(BrowserWindow, { url, width, height, preload }) {
  const win = new BrowserWindow({ width, height, useContentSize: true, show: false, webPreferences: { preload, contextIsolation: false, sandbox: false, backgroundThrottling: false } });
  await (url.startsWith('http') ? win.loadURL(url) : win.loadFile(url));
  win.webContents.debugger.attach('1.3');
  const run = code => win.webContents.executeJavaScript(code, true);
  const media = reduced => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await media(false);
  await run(WATCH);
  await run(`(() => {${require('./motion-slow-frame')}})()`); // MOTION_SLOW_FRAME=250: a busy computer
  // What has played since the last look.
  const played = () => run('window.__played.splice(0)');
  // The pictures of what has left since the last look, each as the words in it.
  const left = async () => (await run('window.__left.splice(0)')).map(parts => {
    for (const part of parts) assert(part.width > 0 && part.height > 0, 'a picture has a size');
    return parts.map(part => part.text).join(' ');
  });
  const clean = async () => assert.deepEqual(await run('window.__blocked'), [], 'the page rules allow the motion');
  // Until what moves has really ended: no check guesses how long a motion takes.
  const rest = () => until("document.getAnimations().every(item => item.playState !== 'running' || item.effect.getTiming().iterations === Infinity)", 'motions at rest').catch(async error => {
    throw new Error(`${error.message}: ${JSON.stringify(await run("document.getAnimations().filter(item => item.playState === 'running').map(item => ({ at: item.currentTime, rate: item.playbackRate, on: String(item.effect.target?.id || item.effect.target?.className), words: item.effect.target?.shadowRoot?.textContent.slice(0, 40), start: item.startTime, now: document.timeline.currentTime }))"))}`);
  });
  const until = async (code, label) => {
    for (let i = 0; i < 300; i++) { if (await run(code)) return; await sleep(30); }
    assert.fail(`timed out: ${label}`);
  };
  const shot = async name => {
    if (!shots) return;
    await rest();
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  assert.equal(await run('document.visibilityState'), 'visible', 'motion is only checked on a page that counts as visible');
  return { win, run, media, played, left, clean, until, shot, rest };
}

async function popup(BrowserWindow, preload) {
  const page = await open(BrowserWindow, { url: path.join(renderer, 'attention-popup.html'), width: 400, height: 560, preload });
  const { run, played } = page;
  const request = extra => ({ id: 'q', type: 'question', locale: 'ko', title: '확인 요청', project: 'mediagw', provider: 'Claude', canDeny: true, denyLabel: '거부', submitLabel: '답변 보내기',
    questions: [{ id: 'a', question: '어디서 실행할까요?', allowOther: true, options: [{ id: 'w', value: 'w', label: 'Windows' }, { id: 'l', value: 'l', label: 'WSL' }] },
      { id: 'b', question: '추가로 필요한 내용이 있나요?', options: [] }], ...extra });
  const send = value => run(`window.__request(${JSON.stringify(value)})`);
  // The height is reported while the card is still arriving, and is the final one.
  await run(`window.__calls.heights.length = 0; window.__ready({ ok: true, request: ${JSON.stringify(request())} })`); // not the loading card's height
  await page.until('window.__calls.heights.length > 0', 'popup height');
  assert.deepEqual(await played(), ['popup-header', 'popup-content'], 'the request fades in over the loading text');
  await page.rest();
  assert.equal(await run('window.__calls.heights[0]'), await run("Math.ceil(document.querySelector('#popupCard').getBoundingClientRect().height)"), 'the card is not scaled while it is measured');
  await page.shot('popup-dark');
  await send(request({ title: '확인 요청', revision: 2 }));
  assert.deepEqual(await played(), [], 'a new revision that reads the same does not fade');
  await send(request({ title: '확인 요청 2' }));
  assert.deepEqual(await played(), ['popupTitle'], 'only the words that changed');
  await run("document.querySelector('.question-next').click()");
  await played();
  await send(request({ title: '확인 요청 3' }));
  assert.deepEqual(await played(), ['popupTitle'], 'going back to the first page is not new words');
  await send(request({ title: '확인 요청 2' }));
  await played();
  await run("document.querySelector('input[data-other=true]').click()");
  await run("document.querySelector('input[data-other=true]').dispatchEvent(new Event('change'))");
  assert.deepEqual(await played(), ['popup-other-wrap'], 'the other field fades in once');
  // One choice: the picked highlight comes from the one before; the list and card keep their size.
  const travels = "document.querySelector('.option-list').getAnimations({ subtree: true }).filter(item => item.id === 'travel').map(item => item.effect.pseudoElement)";
  const travelled = () => run(travels);
  const choose = value => run(`document.querySelector('input[value=${value}]').click(); ${travels}`);
  const size = () => run("[document.querySelector('#popupCard').scrollHeight, document.querySelector('.option-list').offsetHeight]");
  assert.deepEqual([await choose('w'), await run("document.querySelector('.popup-option.is-picked input').value")], [['::before'], 'w'], 'the highlight comes from the choice before');
  assert.deepEqual(await played(), [], 'the other field is gone');
  const height = await size();
  assert.equal((await page.left()).length, 1, 'and leaves a picture');
  await page.rest();
  assert.deepEqual(await size(), height, 'which was not counted in the measured height');
  await page.shot('popup-picked-dark');
  nativeTheme.themeSource = 'light';
  await page.shot('popup-picked-light');
  nativeTheme.themeSource = 'dark';
  assert.deepEqual(await choose('l'), ['::before'], 'and on to the next one');
  assert.deepEqual(await size(), height, 'travelling does not change the measured height');
  await run("document.querySelector('.question-next').click()");
  assert.deepEqual(await played(), ['popup-question', 'question-progress', 'popup-button'], 'the next question, its number and the send button that appears');
  await run("document.querySelector('textarea').value = 'x'; window.__decide = { ok: false, error: { message: '이미 답한 요청입니다.' } }; document.querySelector('input[value=w]').click(); document.querySelector('.popup-form').requestSubmit()");
  await page.until("document.querySelector('.popup-error').textContent !== ''", 'popup error');
  await run("window.__error({ message: '이미 답한 요청입니다.' })");
  assert.deepEqual(await played(), ['popup-error'], 'one failure reported twice fades in once');
  await page.shot('popup-failed-dark');
  nativeTheme.themeSource = 'light';
  await page.shot('popup-light');
  nativeTheme.themeSource = 'dark';
  await page.media(true);
  await run("document.querySelector('.question-previous').click()");
  assert.deepEqual(await played(), [], 'reduced motion: nothing moves');
  await run("document.querySelector('input[value=w]').click(); document.querySelector('input[data-other=true]').click(); document.querySelector('input[value=l]').click()");
  assert.deepEqual([await played(), await page.left(), await travelled()], [[], [], []], 'reduced motion: picks change at once');
  await page.clean();
  assert.equal(await run("getComputedStyle(document.querySelector('.popup-card')).animationDuration"), '0s');
  await page.shot('popup-reduced');
  page.win.destroy();
}

async function tray(BrowserWindow, preload) {
  const page = await open(BrowserWindow, { url: path.join(renderer, 'tray-popover.html'), width: 364, height: 520, preload });
  const { run, played } = page;
  const item = id => ({ id, kind: 'terminal', provider: 'claude', title: `터미널 ${id}`, meta: 'Whitebox', updatedAt: '' });
  const state = (ids, extra = {}) => run(`window.__state(${JSON.stringify({ locale: 'ko', theme: 'dark', terminals: ids.length, runs: 0, items: ids.map(item), more: 0,
    copy: { summary: `세션 ${ids.length}개`, terminalsLabel: '터미널', runsLabel: '직접 실행', unit: '개', recent: '최근', open: 'Whitebox 열기', quit: '종료', quitHint: '터미널은 유지', confirmTitle: 'Whitebox를 종료할까요?', confirmKeep: '터미널 유지', confirmStop: '실행 중지', cancel: '취소', confirmQuit: '종료', tagTerminal: '터미널', tagRun: '실행' }, ...extra })})`);
  const beat = () => run("getComputedStyle(document.querySelector('.dot'), '::after').animationName");
  await state([]);
  assert.equal(await beat(), 'none', 'nothing running: the dot is still');
  assert.deepEqual(await played(), ['head', 'stat', 'stat', 'actions'], 'empty: what there is arrives');
  await run('window.__hidden()');
  await state(['a', 'b']);
  await page.until("document.querySelector('.card').classList.contains('shown')", 'tray shown');
  assert.equal(await beat(), 'ping');
  const parts = ['head', 'stat', 'stat', 'section-label', 'a', 'b', 'actions'];
  assert.deepEqual(await played(), parts, 'opened: its parts arrive one after the other; no row is new');
  // The height reported while the card is still moving in is the finished one.
  assert.equal(await run('window.__calls.heights.at(-1)'), await run("document.querySelector('.card').offsetHeight"));
  await state(['a', 'b']);
  assert.deepEqual(await played(), [], 'a refresh plays nothing');
  await state(['c', 'a', 'b']);
  assert.deepEqual(await played(), ['summary', 'terminalsCount', 'recentCount', 'c', 'a', 'b'].filter(name => name !== 'recentCount'), 'the counts that changed, the new row, and the others make room');
  await page.rest();
  await state(['c', 'b']);
  assert.deepEqual(await page.left(), ['>_터미널 aWhitebox터미널'.replace('>_', 'C')], 'the removed row leaves a picture');
  assert.equal(await run("document.querySelectorAll('.row').length"), 2, 'and is gone from the list at once');
  await page.rest();
  await state(['c', 'a', 'b']);
  await page.rest();
  await played();
  await page.shot('tray-dark');
  await run("document.querySelector('#quit').click()");
  assert.deepEqual(await played(), ['confirm'], 'the question fades in');
  await page.shot('tray-confirm-dark');
  await run("document.querySelector('#cancelQuit').click()");
  assert.deepEqual(await played(), [], 'and closes at once');
  await state(['c'], { theme: 'light' });
  await page.shot('tray-light');
  await played();
  await run('window.__hidden()');
  await state(['d', 'e']);
  assert.deepEqual(await played(), ['head', 'stat', 'stat', 'section-label', 'd', 'e', 'actions'], 'opened again: the parts arrive, no count rolls');
  await page.clean();
  await page.left();
  await page.media(true);
  await state(['f', 'd', 'e']);
  await run("document.querySelector('#quit').click()");
  assert.deepEqual([await played(), await page.left()], [[], []], 'reduced motion: nothing moves');
  await run('window.__hidden()');
  await state([]);
  assert.deepEqual([await played(), await page.left()], [[], []], 'reduced motion: opening and emptying at once');
  assert.equal(await beat(), 'none');
  await page.shot('tray-reduced');
  page.win.destroy();
}

async function detached(BrowserWindow, preload) {
  const page = await open(BrowserWindow, { url: path.join(renderer, 'detached.html'), width: 640, height: 360, preload });
  const { run } = page;
  await page.until("!document.querySelector('#detachedNote').hidden", 'detached note');
  await run("document.querySelector('#detachedTitle').textContent = 'Claude · Whitebox'; document.documentElement.style.setProperty('--wb-panel-color', '#7d9fc8')");
  await run('window.__played.splice(0)');
  await run("document.querySelector('#detachedPin').click()");
  assert.equal((await page.played()).length, 1, 'the pin turns at the press');
  const transition = selector => run(`getComputedStyle(document.querySelector('${selector}')).transitionDuration`);
  assert.match(await transition('#detachedPin'), /^0\.12s/u, 'header buttons change colour softly');
  await page.shot('detached-dark');
  await run("document.documentElement.dataset.theme = 'light'");
  await page.shot('detached-light');
  await page.media(true);
  assert.match(await transition('#detachedPin'), /^0s/u);
  await page.shot('detached-reduced');
  page.win.destroy();
}

// The computer behind the phone page: its own files, and /api answers the test sets.
function computer() {
  const files = { '/': 'phone/index.html', '/phone.js': 'phone/phone.js', '/phone.css': 'phone/phone.css', '/motion.css': 'motion.css', '/motion.js': 'motion.js', '/chat.css': 'styles-terminal-chat.css', '/chat-render.js': 'chat-render.js' };
  const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
  const at = new Date(Date.now() - 600000).toISOString();
  const message = (id, role, text) => ({ id, role, text, timestamp: at });
  const state = { panels: [], listWait: 0, down: false, chatDown: false, sendWait: 0, detailWait: 0, send: { ok: true, job: { midTurn: true } }, upload: true, chat: { available: true, messages: [], revision: '1', state: 'idle', providerPid: 7, creationId: 'c', provider: 'claude' } };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://x');
    const json = value => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
    if (url.pathname === '/api/list') { if (!state.down) return void setTimeout(() => json({ panels: state.panels }), state.listWait); response.writeHead(500); return response.end(); }
    if (url.pathname === '/api/chat') { if (!state.chatDown) return json(state.chat); response.writeHead(500); return response.end(); }
    if (url.pathname === '/api/chat/older') return json({ messages: [message('old-u', 'user', '더 예전 요청'), message('old-a', 'assistant', '더 예전 답')], older: null });
    if (url.pathname === '/api/chat/send') return void setTimeout(() => json(state.send), state.sendWait);
    if (url.pathname === '/api/chat/detail') return void setTimeout(() => json({ available: true, input: 'ls -la', output: 'total 0' }), state.detailWait);
    if (url.pathname === '/api/chat/file') { request.resume(); return void setTimeout(() => { if (state.upload) return json({ path: '/tmp/file' }); response.writeHead(500); response.end(); }, 300); }
    if (url.pathname === '/api/commands') return json({ commands: [{ name: 'compact', insert: '/compact', description: 'compact', source: 'builtin' }, { name: 'clear', insert: '/clear', description: 'clear', source: 'builtin' }] });
    if (url.pathname === '/api/push') return json({ public_key: 'key', on: false });
    if (url.pathname.startsWith('/api/')) return json({ computers: [] });
    if (url.pathname === '/icon.png') { response.writeHead(200, { 'content-type': 'image/png' }); return response.end(fs.readFileSync(path.join(renderer, 'phone', 'icon-192.png'))); }
    const file = files[url.pathname];
    if (!file) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': types[file.split('.').pop()] });
    response.end(fs.readFileSync(path.join(renderer, file), 'utf8').replace('__WHITEBOX_HOST__', 'mac'));
  });
  return { state, server, message };
}

// A fade is on the element now in the log, and further along than before: a
// redraw neither cut it off nor started it over. Fades are slowed to be seen.
async function phoneRedraws(page, state, message) {
  const { run, win } = page;
  const cdp = (method, params) => win.webContents.debugger.sendCommand(method, params);
  const element = (selector, text) => `[...document.querySelectorAll('#log ${selector}')].filter(node => node.textContent.includes('${text}')).at(-1)`;
  const fade = (selector, text = '') => run(`(() => { const node = ${element(selector, text)}; const running = node?.getAnimations().find(item => item.playState === 'running' && item.effect.getKeyframes()[0].opacity !== undefined); return running ? { at: running.currentTime, node: node.dataset.seen === '1' } : null; })()`);
  const mark = (selector, text) => run(`${element(selector, text)}.dataset.seen = '1'`);
  const goesOn = async (selector, redraw, label, text = '') => {
    const before = await fade(selector, text);
    assert(before, `${label}: fading`);
    await mark(selector, text);
    await redraw();
    const after = await fade(selector, text);
    assert(after && !after.node, `${label}: still fading after the redraw: ${JSON.stringify(after)}`);
    assert(after.at >= before.at, `${label}: went on, not over: ${before.at} then ${after.at}`);
  };
  let revision = 100;
  const change = async (values, until) => { Object.assign(state.chat, values, { revision: String(revision += 1) }); await page.until(until, until); };
  const has = text => `document.querySelector('#log').textContent.includes('${text}')`;
  // Earlier messages may still wait in the log: the newest is this check's.
  const newest = state => `[...document.querySelectorAll('.is-pending')].at(-1)?.dataset.state === '${state}'`;
  const send = text => run(`document.querySelector('#text').value = '${text}'; document.querySelector('#compose').requestSubmit()`);

  await cdp('Animation.enable');
  await cdp('Animation.setPlaybackRate', { playbackRate: 0.02 }); // 180 ms lasts 9 s
  state.chat.messages = [message('r1', 'user', '앞 요청'), message('r2', 'assistant', '앞 답')];
  await change({ state: 'idle', working: false, older: null }, has('앞 답'));

  // Sending: the message is drawn, at once drawn again as "sending", and again when the computer answers.
  state.sendWait = 2000;
  await send('느린 요청');
  await page.until(newest('sending'), 'sending');
  assert(await fade('.wb-chat-msg.is-pending'), 'the sent bubble is fading in its first redraws');
  await goesOn('.wb-chat-msg.is-pending', () => page.until(newest('sent'), 'sent'), 'sent bubble');
  // Logged while it still fades: the same message, so the same fade.
  const logged = { ...message('r3', 'user', '느린 요청'), timestamp: new Date().toISOString() };
  await goesOn('.wb-chat-msg.is-user', () => change({ messages: [...state.chat.messages, logged] }, "![...document.querySelectorAll('.is-pending')].some(node => node.textContent.includes('느린 요청'))"), 'logged message', '느린 요청');
  state.sendWait = 0;

  // A new row and the working line, with another redraw in the middle.
  await change({ messages: [...state.chat.messages, message('r4', 'assistant', '새 답')], working: true, state: 'working' }, has('새 답'));
  assert(await fade('.wb-chat-working'), 'the working line fades in');
  await goesOn('.wb-chat-working', () => change({ messages: [...state.chat.messages, message('r5', 'assistant', '더 쓴 답')] }, has('더 쓴 답')), 'working line');
  const background = [{ kind: 'command', label: 'npm run dev', startedAt: new Date().toISOString() }];
  await change({ background, backgroundCount: 1 }, "document.querySelector('.wb-chat-background') !== null");
  await goesOn('.wb-chat-background', () => change({ messages: [...state.chat.messages, message('r6', 'assistant', '또 쓴 답')] }, has('또 쓴 답')), 'background card');
  await change({ messages: [...state.chat.messages, message('r7', 'user', '새 요청')], background: [], backgroundCount: 0, working: false, state: 'idle' }, has('새 요청'));
  await goesOn('.wb-chat-turn .wb-chat-msg.is-user', () => change({ messages: [...state.chat.messages, message('r8', 'assistant', '마지막 답')] }, has('마지막 답')), 'new message', '새 요청');

  // One tool row, whose whole content is read when it opens.
  const tool = { id: 'r10', role: 'tool', title: 'Bash', text: '{"command":"ls"}', more: true, timestamp: new Date().toISOString() };
  await change({ messages: [...state.chat.messages, message('r9', 'user', '목록'), tool, message('r11', 'assistant', '끝')] }, has('끝'));
  state.detailWait = 1000;
  await run("document.querySelector('[data-chat-toggle=\"tool:r10\"]').click()");
  await goesOn('.wb-chat-tool-detail', () => page.until(has('total 0'), 'detail read'), 'single tool row');
  assert(await fade('.wb-chat-tool-detail.is-output'), 'what was read fades in with it');
  // Closing it leaves nothing fading.
  await run("document.querySelector('[data-chat-toggle=\"tool:r10\"]').click()");
  assert.equal(await run("document.querySelector('.wb-chat-tool-detail')"), null);

  await cdp('Animation.setPlaybackRate', { playbackRate: 1 });
  await run('window.__played.splice(0)');
}

// The stop question, the "/" list, upload and error lines, a failed send and
// pressed buttons, in an open chat.
async function phoneChatExtras(page, state) {
  const { run, played, win } = page;
  const cdp = (method, params) => win.webContents.debugger.sendCommand(method, params);
  const hidden = selector => run(`document.querySelector('${selector}').hidden`);

  Object.assign(state.chat, { state: 'working', working: true, revision: '40' });
  await page.until("!document.querySelector('#stop').hidden", 'stop button');
  await played();
  await run("document.querySelector('#stop').click()");
  assert.deepEqual(await played(), ['stopConfirm'], 'the stop question fades in');
  await run("document.querySelector('[data-stop=no]').click()");
  assert.deepEqual([await hidden('#stopConfirm'), await played()], [true, []], 'and closes at once');
  assert.equal((await page.left()).filter(text => text.includes('멈출까요')).length, 1, 'leaving a picture');
  // The header dot beats on through redraws, and stops without the computer or the work.
  const beat = () => run("(() => { const item = document.querySelector('#chatState').getAnimations().find(animation => animation.animationName === 'phone-pulse'); return item ? { startTime: item.startTime } : null; })()");
  await page.until("document.querySelector('#chatState').getAnimations()[0]?.startTime > 0", 'beating');
  const first = await beat();
  Object.assign(state.chat, { revision: '405', messages: [...state.chat.messages, { id: 'beat', role: 'assistant', text: '박동', timestamp: new Date().toISOString() }] });
  await page.until("document.querySelector('#log').textContent.includes('박동')", 'redrawn');
  assert.deepEqual(await beat(), first, 'a redraw does not start the beat over');
  state.chatDown = true;
  await page.until("document.querySelector('#chatState').classList.contains('is-lost')", 'lost');
  assert.equal(await beat(), null, 'no beat without the computer');
  state.chatDown = false;
  await page.until("!document.querySelector('#chatState').classList.contains('is-lost')", 'back');
  assert(await beat());
  Object.assign(state.chat, { state: 'idle', working: false, revision: '41' });
  await page.until("document.querySelector('#stop').hidden", 'idle');
  assert.equal(await beat(), null, 'the work ended: the dot is still');

  // No file left over: a send with one uploads it before the message goes.
  await run("for (let button; (button = document.querySelector('[data-unattach]'));) button.click()");

  // The "/" list. A hidden window gets focus and blur events only when told it has focus.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  const type = text => run(`(() => { const box = document.querySelector('#text'); box.focus(); box.value = '${text}'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const enter = () => run("(() => { const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); document.querySelector('#text').dispatchEvent(key); return [key.defaultPrevented, document.querySelector('#text').value]; })()");
  const opened = () => page.until("!document.querySelector('#slash').hidden && document.querySelector('#slash button') !== null && getComputedStyle(document.querySelector('#slash')).opacity === '1'", 'slash list');
  await type('/');
  await opened();
  // Closing: still drawn and fading, with its rows, but a tap goes to what is under it.
  const closing = await run(`(async () => {
    const box = document.querySelector('#slash'), at = box.querySelector('button').getBoundingClientRect(), x = at.x + 20, y = at.y + at.height / 2;
    document.querySelector('#text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return { drawn: box.getClientRects().length, rows: box.querySelectorAll('button').length, through: !box.contains(document.elementFromPoint(x, y)), x, y };
  })()`);
  assert.deepEqual([closing.drawn, closing.rows, closing.through], [1, 2, true], 'a closing list fades at full size and lets taps through');
  assert.deepEqual(await enter(), [false, '/'], 'a closed list does not take Enter');
  await type('/');
  await opened();
  await run("document.querySelector('#slash button').click()");
  assert.deepEqual([await run("document.querySelector('#text').value"), await hidden('#slash')], ['/compact ', true], 'picking a command writes it and closes the list');
  assert.deepEqual(await enter(), [false, '/compact ']);
  await type('/');
  await opened();
  await run("document.querySelector('#text').blur()"); // the keyboard is put away
  await page.until("document.querySelector('#slash').hidden", 'closed with the keyboard');
  await type('/');
  await opened();
  await run("document.querySelector('#compose').requestSubmit()");
  assert.equal(await hidden('#slash'), true, 'sending closes the list');
  await page.until("document.querySelector('#text').value === '' && document.querySelector('.is-pending') !== null", 'sent with the list open');

  // A send the computer refuses: the bubble arrives, its border turns softly.
  await sleep(1700);
  await played();
  state.send = { ok: false, job: { error: 'no' } };
  await type('안 되는 요청');
  await run("document.querySelector('#compose').requestSubmit()");
  await page.until("document.querySelector('.is-pending[data-state=failed]') !== null", 'failed send');
  assert.deepEqual(await played(), ['message:안 되는 요청', 'border']);
  await sleep(1700);
  assert.deepEqual(await played(), [], 'a failed message stays quiet');
  await run("document.querySelector('.is-pending[data-state=failed] [data-discard]').click()");
  state.send = { ok: true, job: { midTurn: true } };
  await played();

  // Upload progress and a short error use the same line: it fades in when it appears.
  // The characters that can end a script or a line are escaped, as in terminal-chat-mode.js.
  const lit = value => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const attach = names => run(`(() => { const data = new DataTransfer(); for (const name of ${lit(names)}) data.items.add(new File(['x'], name)); const pick = document.querySelector('#filePick'); pick.files = data.files; pick.dispatchEvent(new Event('change')); })()`);
  await attach(['three.txt', 'four.txt']);
  await page.rest();
  await played();
  await run("document.querySelector('#compose').requestSubmit()");
  await page.until("document.querySelector('#off').textContent.includes('2/2')", 'second upload');
  assert.deepEqual((await played()).filter(name => name === 'off'), ['off'], 'progress fades in once, then only its number changes');
  await page.until("document.querySelector('#off').hidden", 'uploaded');
  state.upload = false;
  await attach(['five.txt']);
  await page.rest();
  await played();
  await run("document.querySelector('#compose').requestSubmit()");
  await page.until("document.querySelector('#off').textContent.includes('500')", 'upload failed');
  await sleep(100);
  assert.deepEqual((await played()).filter(name => name === 'off'), ['off', 'off'], 'the progress fades in, and then the error that takes its place');
  state.upload = true;
  await run("for (let button; (button = document.querySelector('[data-unattach]'));) button.click()");
  await page.until("document.querySelector('#off').hidden", 'line gone');
  await attach(Array.from({ length: 11 }, (_, index) => 'many' + index));
  assert.equal((await played()).filter(name => name === 'off').length, 1, 'a short notice fades in');
  await page.rest();
  await run("for (let button; (button = document.querySelector('[data-unattach]'));) button.click()");

  // Pressed shows at once on every button of the chat, /chat.css's own included.
  await cdp('DOM.enable');
  await cdp('CSS.enable');
  const { root } = await cdp('DOM.getDocument', { depth: -1 });
  for (const selector of ['.wb-chat-copy', '.wb-chat-badge', '#send', '#attach', '#back', '#model']) {
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    assert(nodeId, selector);
    const duration = () => run(`getComputedStyle(document.querySelector('${selector}')).transitionDuration`);
    assert.match(await duration(), /^0\.12s/u, `${selector} fades its colour`);
    await cdp('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
    assert.match(await duration(), /^0s/u, `${selector} shows pressed at once`);
    await cdp('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  }
  await run("document.querySelector('#text').value = ''");
  // Nothing is left moving when the next check slows the page's clock (CDP
  // moves the start of what runs then far into the future).
  await page.rest();
  await played();
}

async function phone(BrowserWindow, preload) {
  const { state, server, message } = computer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const terminal = (id, extra = {}) => ({ id, title: `작업 ${id}`, provider: 'claude', state: 'idle', ...extra });
  const panel = terminals => [{ id: 'p', projectId: 's', project: 'Whitebox', panel: '백엔드', terminals }];
  state.panels = panel([terminal('a'), terminal('b')]);
  state.listWait = 1000; // the first list comes after the page is being watched
  let page;
  try {
    page = await open(BrowserWindow, { url: `http://127.0.0.1:${server.address().port}/`, width: 390, height: 760, preload });
    const { run, played } = page;
    const listed = ids => page.until(`[...document.querySelectorAll('#panels [data-surface]')].map(row => row.dataset.surface).join() === '${ids}'`, `list ${ids}`);
    await listed('a,b');
    state.listWait = 0;
    assert.deepEqual(await played(), ['project-head', 'panel-head', 'a', 'b'], 'the list arrives once, part after part, when the page is opened');
    await sleep(3300);
    assert.deepEqual(await played(), [], 'a list refresh plays nothing');
    state.panels = panel([terminal('a', { state: 'working' }), terminal('b'), terminal('n')]);
    await listed('a,b,n');
    assert.deepEqual(await played(), ['summary', 'n', 'chip'], 'the changed count, a new row and a new state');
    // More at work: the counts roll. A row that goes leaves a picture.
    await page.rest();
    state.panels = panel([terminal('a', { state: 'working' }), terminal('b', { state: 'working' }), terminal('n')]);
    await page.until("document.querySelector('#summary').textContent.endsWith('2')", 'two working');
    assert.deepEqual(await played(), ['summary', 'project-count', 'chip']);
    state.panels = panel([terminal('a', { state: 'working' }), terminal('n')]);
    await listed('a,n');
    assert.equal((await page.left()).filter(text => text.includes('작업 b')).length, 1, 'the removed row leaves a picture');
    // A browser that cannot make the picture (an older Safari): the row is just gone.
    await run("window.__shadow = Element.prototype.attachShadow; Element.prototype.attachShadow = () => { throw new Error('unsupported'); }; true");
    state.panels = panel([terminal('a', { state: 'working' })]);
    await listed('a');
    assert.deepEqual([await page.left(), await run("[...document.body.children].filter(node => node.inert || node.querySelector('[data-surface]') && node.id !== 'list').length")], [[], 0], 'no picture and nothing left behind');
    await run('Element.prototype.attachShadow = window.__shadow; true');
    state.panels = panel([terminal('a', { state: 'working' }), terminal('b'), terminal('n')]);
    await listed('a,b,n');
    await page.rest();
    // "+ 새 세션": the choices arrive one after the other, and leave when closed.
    await played();
    assert.equal(await run("document.querySelector('.add').click(); [...document.querySelectorAll('.new-pick button')].filter(node => node.getAnimations().length).length"), 2, 'each choice arrives');
    await page.rest();
    await run("document.querySelector('.add').click()");
    assert.equal((await page.left()).filter(text => text.includes('Claude')).length, 1, 'closed: a picture of the choices');
    await page.rest();
    await played();
    await page.shot('phone-list-dark');
    state.down = true;
    await page.until("!document.querySelector('#notice').hidden", 'offline');
    await sleep(3300);
    assert.deepEqual(await played(), ['notice'], 'the offline notice fades in once, not at every retry');
    state.down = false;
    await page.until("document.querySelector('#notice').hidden", 'back online');
    assert.deepEqual(await played(), [], 'and is gone at once');
    assert.equal((await page.left()).filter(text => text.includes('연결할 수 없어요')).length, 1, 'leaving a picture');
    await run("window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })); window.__worker()");
    await page.until("!document.querySelector('#notify').hidden", 'notify button');
    assert.deepEqual(await played(), ['install', 'notify'], 'the two buttons fade in when they appear');
    await run("document.querySelector('#notify').click()");
    await page.until("!document.querySelector('#installHint').hidden", 'refusal');
    await run("document.querySelector('#notify').click()");
    await sleep(200);
    assert.deepEqual(await played(), ['installHint'], 'the same refusal again does not replay');

    state.chat.messages = [message('u1', 'user', '첫 요청'), message('a1', 'assistant', '첫 답')];
    await run("document.querySelector('[data-surface=b]').click()");
    await page.until("document.querySelector('#log').textContent.includes('첫 답')", 'conversation');
    assert.deepEqual(await played(), ['chat', 'wb-chat-column', 'model'], 'the chat comes in, then what was read and the model chip; no row of its past');
    await sleep(1700);
    assert.deepEqual(await played(), [], 'a poll plays nothing');
    const say = async (messages, extra = {}) => {
      Object.assign(state.chat, { messages, revision: String(Number(state.chat.revision) + 1), ...extra });
      await page.until(`document.querySelector('#log').textContent.includes(${JSON.stringify(messages.at(-1).text)})`, messages.at(-1).text);
    };
    const talk = [...state.chat.messages, message('u2', 'user', '둘째 요청'), message('a2', 'assistant', '둘째 답')];
    await say(talk);
    assert.deepEqual(await played(), ['message:둘째 요청', 'wb-chat-ai'], 'only the new request and its answer arrive');
    // A message sent from here arrives once, not again when the conversation logs it.
    state.chat.state = 'working'; state.chat.working = true; state.chat.revision = '10';
    await page.until("document.querySelector('.wb-chat-working') !== null", 'working line');
    assert.deepEqual(await played(), ['wb-chat-working', 'stop', 'force'], 'the working line, and the two buttons that come with work');
    await run("document.querySelector('#text').value = '셋째 요청'; document.querySelector('#compose').requestSubmit()");
    await page.until("document.querySelector('.is-pending') !== null", 'sent message');
    await sleep(1700);
    assert.deepEqual(await played(), ['message:셋째 요청'], 'the sent bubble arrives once');
    const third = { ...message('u3', 'user', '셋째 요청'), timestamp: new Date().toISOString() };
    await say([...talk, third], { state: 'idle', working: false });
    await page.until("document.querySelector('.is-pending') === null", 'logged');
    assert.deepEqual(await played(), [], 'logged, it is the same message');
    await page.shot('phone-chat-dark');
    // Opened by a tap: its content fades; redrawn open by a poll: nothing.
    const work = [...talk, third, { id: 't1', role: 'tool', title: 'Bash', text: '{"command":"npm test"}', timestamp: state.chat.messages[0].timestamp }, message('a3', 'assistant', '셋째 답')];
    await say(work);
    await played();
    await run("document.querySelector('[data-chat-toggle=\"tool:t1\"]').click()");
    assert.deepEqual(await played(), ['wb-chat-tool-detail', 'wb-chat-badge-chevron'], 'what opened fades and its chevron turns');
    await say([...work, message('a4', 'assistant', '덧붙임')]);
    assert.deepEqual(await played(), ['wb-chat-msg'], 'the open row is not played again');
    // An opened group: its rows one after the other.
    const call = id => ({ id, role: 'tool', title: 'Bash', text: '{"command":"ls"}', timestamp: state.chat.messages[0].timestamp });
    await say([...work, message('a4', 'assistant', '덧붙임'), message('u9', 'user', '여럿'), call('g1'), call('g2'), call('g3'), message('a9', 'assistant', '묶음 끝')]);
    await page.rest(); await played();
    assert.deepEqual(await run("document.querySelector('[data-chat-toggle=\"group:g1\"]').click(); [...document.querySelectorAll('.wb-chat-rail > *')].map(node => node.getAnimations()[0]?.effect.getTiming().delay)"), [0, 30, 60], 'each row of the group a little later');
    await page.rest();
    await run("document.querySelector('[data-chat-toggle=\"group:g1\"]').click()");
    await played();
    state.chat.older = 'cursor'; state.chat.revision = '30';
    // Loaded by the button, or already by the reader's place being near the top.
    await page.until("document.querySelector('[data-chat-older]') !== null || document.querySelector('#log').textContent.includes('더 예전 요청')", 'older');
    await run("document.querySelector('[data-chat-older]')?.click()");
    await page.until("document.querySelector('#log').textContent.includes('더 예전 요청')", 'older rows');
    assert.deepEqual(await played(), [], 'rows loaded above are not arrivals');
    // A question box: arrives when it opens, stays quiet while the screen's words change.
    Object.assign(state.chat, { state: 'waiting', question: '1. 예\n2. 아니요', revision: '31' });
    await page.until("!document.querySelector('#question').hidden", 'question');
    await sleep(1700);
    assert.deepEqual(await played(), ['question']);
    await page.shot('phone-question-dark');
    Object.assign(state.chat, { state: 'idle', question: '', revision: '32' });
    await page.until("document.querySelector('#question').hidden", 'question gone');
    assert.equal((await page.left()).filter(text => text.includes('Enter')).length, 1, 'the question box leaves a picture');
    // Two questions held by the AI: the picked answer's highlight travels.
    const held = { key: 'k', questions: ['먼저?', '다음?'].map(question => ({ question, header: '', multiSelect: false, options: [{ label: '예' }, { label: '아니요' }, { label: '나중에' }] })) };
    Object.assign(state.chat, { state: 'waiting', held, revision: '33' });
    await page.until("document.querySelectorAll('.held [data-held-q]').length === 6", 'held questions');
    // What the tap starts, read in the same step.
    const pick = label => run(`document.querySelector('.held [data-held-q="0"][data-held-label="${label}"]').click();
      document.querySelector('.held').getAnimations({ subtree: true }).filter(item => item.id === 'travel').length`);
    assert.equal(await pick('예'), 0, 'the first pick is simply there');
    assert.equal(await pick('나중에'), 1);
    assert.equal(await run("document.querySelector('.held [aria-pressed=true]').dataset.heldLabel"), '나중에', 'picked at once');
    await page.shot('phone-held-dark');
    Object.assign(state.chat, { state: 'idle', held: null, revision: '34' });
    await page.until("document.querySelector('#question').hidden", 'held gone');
    await page.left();
    await played();
    await run("document.querySelector('#back').click()");
    await listed('a,b,n');
    assert.deepEqual(await played(), ['list'], 'back: the list comes in, finished');
    await run("document.querySelector('[data-surface=b]').click()");
    await page.until("document.querySelector('#log').textContent.includes('덧붙임')", 'again');
    assert.deepEqual(await played(), ['chat', 'wb-chat-column'], 'opened again: no row is replayed');
    // Attachments: only the added one arrives.
    const attach = name => run(`(() => { const data = new DataTransfer(); data.items.add(new File(['x'], '${name}')); const pick = document.querySelector('#filePick'); pick.files = data.files; pick.dispatchEvent(new Event('change')); })()`);
    await attach('one.txt'); await page.rest(); await attach('two.txt');
    assert.deepEqual(await played(), ['wb-chat-file', 'wb-chat-file'], 'each added file arrives once');
    await page.rest();
    await run("document.querySelector('[data-unattach]').click()");
    assert.deepEqual(await played(), ['wb-chat-file'], 'the removed file is gone at once and the other closes up');
    assert.equal((await page.left()).filter(text => text.includes('one.txt')).length, 1, 'leaving a picture');
    assert.equal(await run("document.querySelectorAll('.wb-chat-file').length"), 1);
    await phoneChatExtras(page, state);
    await phoneRedraws(page, state, message);
    await page.media(true);
    await page.left();
    await say([...work, message('a5', 'assistant', '조용한 답')]);
    await run("document.querySelector('#back').click()");
    await listed('a,b,n');
    state.panels = panel([terminal('a'), terminal('n'), terminal('z')]);
    await listed('a,n,z');
    assert.deepEqual(await played(), [], 'reduced motion: nothing moves');
    await page.shot('phone-list-reduced');
    await run("document.querySelector('[data-surface=a]').click()");
    await page.until("document.querySelector('#log').textContent.includes('조용한 답')", 'reduced chat');
    assert.deepEqual(await played(), []);
    await page.shot('phone-chat-reduced');
    assert.deepEqual(await page.left(), [], 'reduced motion: nothing leaves a picture');
    await page.clean();
  } finally {
    if (page) page.win.destroy();
    server.closeAllConnections();
    server.close();
  }
}

module.exports = async function companionMotion({ BrowserWindow }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-companion-motion-'));
  const preload = path.join(folder, 'preload.js');
  fs.writeFileSync(preload, PRELOAD);
  nativeTheme.themeSource = 'dark';
  // Closing the last page between two checks must not end the app.
  const keeper = new BrowserWindow({ show: false });
  try {
    for (const check of [popup, tray, detached, phone]) {
      await check(BrowserWindow, preload);
      console.log(`PASS companion motion: ${check.name}`);
    }
  } finally {
    keeper.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  }
};
