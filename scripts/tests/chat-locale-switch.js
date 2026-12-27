'use strict';
// The new-chat start screen and a running chat follow a language change in
// place, on screen and while put away: every word of theirs, with the typed
// text, the files, the focus, the choices and an open menu left as they are.
// Part of the language check (workspace-locale-switch.js); main's side of the
// chat is played by the start-screen fixture (chat-start-screen.js).
const assert = require('node:assert/strict');

module.exports = async function chatLocaleChecks({ evaluate, waitFor, win, fixture }) {
  const json = JSON.stringify, settle = ms => new Promise(resolve => setTimeout(resolve, ms));
  const choose = locale => evaluate(`(() => { const list = document.querySelector('#wbLanguage'); list.value = ${json(locale)}; list.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const start = `document.querySelector('.wb-chat-start')`;
  // Every word a node shows or tells: its text and its spoken and hovered names.
  const words = node => evaluate(`(() => {
    const found = [], walker = document.createTreeWalker(${node}, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let at = walker.currentNode; at; at = walker.nextNode()) {
      if (at.nodeType === Node.TEXT_NODE) { if (at.data.trim()) found.push(at.data.trim()); }
      else for (const name of ['aria-label', 'title', 'placeholder', 'alt']) if (at.getAttribute(name)) found.push(name + '=' + at.getAttribute(name));
    }
    return found;
  })()`);
  const korean = list => list.filter(word => /[가-힣]/u.test(word));
  // Through every language and back: nothing Korean is left on the way, each
  // expected word is there, and in Korean again it reads exactly as before.
  async function round(node, expected, kept, label) {
    const before = await words(node), state = await kept();
    assert(korean(before).length > 3, `${label}: starts in Korean`);
    for (const locale of ['en', 'zh-CN']) {
      await choose(locale); await settle(300);
      const now = await words(node);
      assert.deepEqual(korean(now), [], `${label}, ${locale}: no Korean left`);
      for (const word of expected[locale]) assert(now.some(item => item.includes(word)), `${label}, ${locale}: "${word}" in ${json(now)}`);
      assert.deepEqual(await kept(), state, `${label}, ${locale}: what the person had is kept`);
    }
    await choose('ko'); await settle(300);
    assert.deepEqual(await words(node), before, `${label}: Korean again, word for word`);
    assert.deepEqual(await kept(), state, `${label}: and everything the person had`);
  }
  const attach = (node, names) => evaluate(`(() => { const data = new DataTransfer(); for (const name of ${json(names)}) data.items.add(new File(['x'], name, { type: 'text/plain' }));
    ${node}.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); return true; })()`);

  // ---- The start screen, with a line for everything it can say.
  await evaluate('window.confirm = () => true; document.querySelector("#wbSettings").close?.(); true');
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  await evaluate('document.querySelector("#wbSpaces .wb-space-row [data-new-panel], [data-action=new]").click()');
  await waitFor(`${start}?.isConnected && !${start}.querySelector('[data-chat-control=model]').hidden && !${start}.querySelector('[data-chat-control=options]').hidden`, 'the start screen');
  await evaluate('window.__localeChatStart = document.querySelector(".wb-chat-start"); true');
  const startNode = 'window.__localeChatStart', control = name => `${startNode}.querySelector('[data-chat-control=${name}]')`;
  const pick = async (name, value) => { await evaluate(`${control(name)}.click()`); await evaluate(`${startNode}.querySelector('.wb-chat-menu [data-chat-row="${value}"]').click()`); };
  await evaluate(`${startNode}.querySelector('input[value=claude]').click()`);
  await pick('model', 'opus'); await pick('effort', 'high');
  await pick('permission', 'bypass'); await pick('options', 'codeMode');
  await evaluate(`(() => { const row = name => document.querySelector('.wb-chat-start .wb-chat-menu [data-chat-row=' + name + ']').click(); row('fast'); row('fast-on'); return true; })()`);
  // Its switches leave the options menu open. An open menu has its own round below.
  await evaluate(`${startNode}.querySelector('.wb-chat-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  assert.equal(await evaluate(`${startNode}.querySelector('.wb-chat-menu').matches(':popover-open')`), false, 'the options menu is closed');
  await attach(startNode, Array.from({ length: 11 }, (_, index) => `file-${index}.txt`));
  assert.equal(await evaluate(`${startNode}.querySelector('.wb-start-error').hidden || ${startNode}.querySelector('.wb-start-cost').hidden`), false, 'an error and the cost are on the screen');
  await evaluate(`(() => { const box = ${startNode}.querySelector('textarea'); box.focus(); box.value = 'TYPED TEXT'; box.setSelectionRange(2, 5); return true; })()`);
  const startKept = () => evaluate(`(() => { const node = ${startNode}, box = node.querySelector('textarea'), menu = node.querySelector('.wb-chat-menu');
    return [box.value, box.selectionStart, box.selectionEnd, document.activeElement === box, document.activeElement === menu, menu.matches(':popover-open'), menu.querySelector('.is-active')?.dataset.chatRow,
      node.querySelectorAll('.wb-chat-file').length, node.querySelector('input:checked').value, [...node.querySelectorAll('[data-chat-control]')].map(item => [item.dataset.chatControl, item.hidden, item.className, item.getAttribute('aria-pressed')])]; })()`);
  const startWords = { en: ['What should we work on?', 'Code mode', 'Bypass permissions', 'High', 'Attach up to 10 files', 'Fast runs on Opus 5.5'], 'zh-CN': ['代码模式', '绕过权限', '附加', 'Opus 5.5'] };
  await round(startNode, startWords, startKept, 'start screen');
  await evaluate(`${control('effort')}.click()`);
  await evaluate(`${startNode}.querySelector('.wb-chat-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
  await round(startNode, { en: ['Low', 'Splits the work across many agents'], 'zh-CN': ['分给多个代理'] }, startKept, 'start screen with an open menu');
  await evaluate(`${startNode}.querySelector('.wb-chat-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);

  // The words that follow the mode, in the sidebar and the footer.
  const modeWords = () => evaluate(`[document.querySelector('#wbNewHint').textContent, document.querySelector('#wbNewShortcut').textContent, document.querySelector('[data-action=new-independent]').title, document.querySelector('#wbSpaces .wb-project-add span').textContent]`);
  const inKorean = await modeWords();
  assert(inKorean.every(word => word.includes('새 채팅') || word === '채팅'), json(inKorean));
  for (const locale of ['en', 'zh-CN']) { await choose(locale); assert.deepEqual(korean(await modeWords()), [], `${locale}: new-chat words of the sidebar`); }
  await choose('ko'); assert.deepEqual(await modeWords(), inKorean);

  // Put away (terminal mode takes it off the page), it changes too.
  const shown = await words(startNode);
  await evaluate('document.querySelector("[data-workspace-mode=terminal]").click()');
  await waitFor(`!${startNode}.isConnected`, 'the start screen is put away');
  await choose('en'); await choose('zh-CN'); await choose('en');
  assert.deepEqual(korean(await words(startNode)), [], 'put away: no Korean left');
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  if (!await evaluate(`${startNode}.isConnected`)) await evaluate('document.querySelector("#wbSpaces .wb-space-row [data-new-panel]").click()');
  await waitFor(`${startNode}.isConnected`, 'the start screen again');
  assert.deepEqual(korean(await words(startNode)), [], 'shown again: no Korean left');
  assert.equal(await evaluate(`${startNode}.querySelector('textarea').value`), 'TYPED TEXT');
  await choose('ko'); await settle(300);
  assert.deepEqual((await words(startNode)).sort(), shown.sort(), 'and Korean word for word');

  // A start that failed says why in the language of the moment, not of the failure.
  await evaluate(`${startNode}.querySelectorAll('[data-chat-unattach]').forEach(() => ${startNode}.querySelector('[data-chat-unattach]').click()); true`);
  fixture.failNext({ code: 'CWD_INVALID', error: 'x' });
  const send = () => evaluate(`${startNode}.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await send();
  await waitFor(`${startNode}.querySelector('.wb-start-error').textContent.includes('작업 폴더를 찾을 수 없어요')`, 'why it failed');
  await waitFor(`document.activeElement === ${startNode}.querySelector('textarea')`, 'the words that came back can be typed on at once');
  await round(startNode, { en: ['folder'], 'zh-CN': ['文件夹'] }, startKept, 'start screen after a failed start');

  // ---- A running chat, with a refused change, a held message and a failed one.
  const settings = { ok: true, known: true, hasUltracode: true, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium', speeds: [{ id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: 'Opus 5.5' }], effort: 'high', ultracode: false, speed: 'fast' };
  let release = null;
  const plain = fixture.collaboration;
  fixture.collaboration = async payload => {
    if (payload.operation === 'chat-settings') return settings;
    if (payload.operation === 'chat-setting') { await new Promise(resolve => { release = resolve; }); return { ok: false, code: 'NOT_CONFIRMED', error: 'x' }; }
    if (payload.operation === 'chat-send') return { ok: false, job: {} };
    return plain.call(fixture, payload);
  };
  try {
    const sent = fixture.starts.length;
    await send();
    await waitFor(`document.querySelector('#wbCanvas .wb-pane.is-chat .wb-chat-msg.is-pending')`, 'the new chat');
    const job = [...fixture.jobs.values()].at(-1); assert.equal(fixture.starts.length, sent + 1);
    fixture.deliver(job.id);
    await evaluate(`window.__localeChat = document.querySelector('#wbCanvas .wb-pane[data-terminal-id=${json(job.targetId)}] .wb-chat'); true`);
    const chat = 'window.__localeChat', row = name => `${chat}.querySelector('[data-chat-control=${name}]')`;
    const box = `${chat}.querySelector('.wb-chat-composer textarea')`, menu = `${chat}.querySelector('.wb-chat-menu')`;
    await waitFor(`${row('effort')} && !${row('effort')}.hidden && ${row('effort')}.getAttribute('aria-disabled') === 'false' && ${chat}.innerText.includes('ANSWER TYPED TEXT')`, 'the running chat');
    const type = text => evaluate(`${box}.value = ${json(text)}; ${box}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`);
    await evaluate(`${row('effort')}.click()`); await evaluate(`${menu}.querySelector('[data-chat-row=low]').click()`);
    await waitFor(`${row('effort')}.classList.contains('is-waiting')`, 'a change on its way');
    await type('HELD');
    const chatKept = () => evaluate(`(() => { const box = ${box}, menu = ${menu};
      return [box.value, box.selectionStart, box.selectionEnd, document.activeElement === box, document.activeElement === menu, menu.matches(':popover-open'), menu.querySelector('.is-active')?.dataset.chatRow,
        ${chat}.querySelectorAll('.wb-chat-file').length, [...${chat}.querySelectorAll('.is-pending')].map(item => item.dataset.state), [...${chat}.querySelectorAll('[data-chat-control]')].map(item => [item.dataset.chatControl, item.hidden, item.className])]; })()`);
    await round(chat, { en: ['Changing', 'Sends after the setting has changed'], 'zh-CN': ['正在更改'] }, chatKept, 'chat during a change');
    release();
    await waitFor(`${chat}.querySelector('.is-pending[data-state=held]')`, 'a held message');
    await type('FAILED');
    await waitFor(`${chat}.querySelector('.is-pending[data-state=failed]')`, 'a failed message');
    await attach(chat, ['note.txt']);
    await evaluate(`${box}.focus(); ${box}.value = 'DRAFT TEXT'; ${box}.setSelectionRange(1, 4); true`);
    const chatWords = { en: ['Reasoning effort · High', 'Send anyway', 'Could not confirm the change', 'Attach files or images', 'On'], 'zh-CN': ['仍然发送', '无法确认是否已更改', '推理'] };
    await round(chat, chatWords, chatKept, 'running chat');
    await evaluate(`${row('effort')}.click()`);
    await evaluate(`${menu}.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))`);
    await round(chat, { en: ['Splits the work across many agents'], 'zh-CN': ['分给多个代理'] }, chatKept, 'running chat with an open menu');
    await evaluate(`${menu}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    // Behind its terminal while the language changes, then shown again.
    const toggle = () => evaluate(`document.querySelector('.wb-pane[data-terminal-id=${json(job.targetId)}] [data-chat-terminal]').click()`);
    const visible = await words(chat);
    // The typed text goes with the person to the terminal, so only the words are compared.
    await evaluate(`${box}.value = ''; true`);
    await toggle(); await waitFor(`${chat}.hidden`, 'the terminal view');
    await choose('zh-CN'); await choose('en');
    await toggle(); await waitFor(`!${chat}.hidden`, 'the chat again'); await settle(300);
    assert.deepEqual(korean(await words(chat)), [], 'a chat behind its terminal follows too');
    await choose('ko'); await settle(300);
    assert.deepEqual(await words(chat), visible, 'and Korean word for word');
  } finally { fixture.collaboration = plain; release?.(); }
  console.log('PASS language switch in the chat: start screen and running chat in ko, en and zh-CN, shown and put away, with text, files, focus, choices and open menus kept');
};
