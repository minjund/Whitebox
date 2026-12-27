'use strict';
// The first-run choice between the chat and terminal views, in the real
// renderer with real PTYs: when it shows, what each answer does and what is saved.
const assert = require('node:assert/strict');

const KEY = 'whitebox:workspace:v2', OLDER = 'whitebox:dashboard-preferences:v2';
const WORDS = {
  ko: ['어떤 화면으로 시작할까요?', '채팅 화면', '메시지를 써서 Claude나 Codex에게 일을 맡겨요. 답변도 대화로 보여요.', '터미널 화면', '셸을 열고 명령어를 직접 입력해요. claude, codex도 여기서 실행해요.', '나중에 위쪽의 ‘터미널 / 채팅’ 버튼으로 언제든 바꿀 수 있어요.'],
  en: ['How do you want to start?', 'Chat view', 'Write a message to give Claude or Codex a task. Answers appear as a conversation.', 'Terminal view', 'Open a shell and type commands yourself. Run claude or codex here too.', 'You can switch any time with the Terminal / Chat buttons at the top.'],
  'zh-CN': ['想用哪种界面开始？', '聊天界面', '发消息把任务交给 Claude 或 Codex，回答也以对话形式显示。', '终端界面', '打开 Shell，自己输入命令。claude、codex 也在这里运行。', '之后可随时用顶部的“终端 / 聊天”按钮切换。'],
};

async function run({ evaluate, waitFor, manager, win, reload, creation, setWorkspaces }) {
  const json = value => JSON.stringify(value);
  const screen = '#wbCanvas > .wb-first-run', start = '#wbCanvas > .wb-chat-start';
  const visible = selector => `Boolean(document.querySelector(${json(selector)})?.getClientRects().length)`;
  const card = mode => `document.querySelector('${screen} [data-first-run=${mode}]')`;
  const state = () => evaluate('JSON.stringify(WhiteboxWorkspace.getState())').then(JSON.parse);
  const saved = () => evaluate(`localStorage.getItem('${KEY}')`).then(value => JSON.parse(value || '{}'));
  const pressed = () => evaluate(`Object.fromEntries([...document.querySelectorAll('[data-workspace-mode]')].map(node => [node.dataset.workspaceMode, node.getAttribute('aria-pressed')]))`);
  const settle = ms => new Promise(resolve => setTimeout(resolve, ms));
  const idle = () => waitFor('!WhiteboxWorkspace.getState().busy', 'the workspace is idle');
  const choiceSaved = label => waitFor(`(() => {
    const value = JSON.parse(localStorage.getItem('${KEY}'));
    return value?.viewMode === 'chat' && !('startChoice' in value);
  })()`, label);
  const shown = async label => assert.equal(await evaluate(visible(screen)), true, label);
  const hidden = async label => assert.equal(await evaluate(visible(screen)), false, label);
  // An empty profile (Korean), with `extra` entries, and no terminal left in the host.
  const fresh = async (extra = {}) => {
    await reload(`localStorage.setItem('fixture', '1')`);
    for (const item of manager.list()) { await manager.stop(item.id).catch(() => {}); await manager.close(item.id); }
    await reload(`localStorage.clear(); for (const [key, value] of Object.entries(${json({ 'whitebox:locale:v1': 'ko', ...extra })})) localStorage.setItem(key, value)`);
  };

  // A true first run: the app is up (reload waits for WhiteboxWorkspace) with the choice on screen.
  await fresh();
  await shown('a first run asks');
  let now = await state();
  assert.deepEqual([now.viewMode, now.activeId, now.busy, manager.list().length], ['chat', '', false, 0], 'the state the packaged update driver looks for');
  assert.deepEqual(await pressed(), { terminal: 'false', chat: 'false' }, 'the switch shows nothing as chosen yet');
  await waitFor(`document.activeElement === document.querySelector('${screen}')`, 'the screen has the focus');
  await settle(50);
  assert.deepEqual([(await saved()).viewMode, (await saved()).startChoice], ['chat', 'pending'], 'a save before the choice says it is open');

  // Words, names and descriptions, translated in place when the language changes.
  const words = () => evaluate(`(() => { const by = id => document.getElementById(id).textContent, root = document.querySelector('${screen}');
    const cards = [...root.querySelectorAll('button')].flatMap(node => [by(node.getAttribute('aria-labelledby')), by(node.getAttribute('aria-describedby'))]);
    return [by(root.getAttribute('aria-labelledby')), ...cards, by(root.getAttribute('aria-describedby'))]; })()`);
  for (const locale of ['ko', 'en', 'zh-CN']) {
    await evaluate(`(() => { const select = document.querySelector('#wbLanguage'); select.value = ${json(locale)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.deepEqual(await words(), WORDS[locale], `${locale} words`);
    // Both themes and a narrow or low window: everything can be reached and nothing runs off the side.
    for (const [width, height, theme] of [[1450, 900, 'light'], [640, 720, 'dark'], [360, 420, 'light']]) {
      win.setContentSize(width, height);
      await waitFor(`innerWidth === ${width} && innerHeight === ${height}`, 'window size');
      const fit = await evaluate(`(() => { document.documentElement.dataset.theme = ${json(theme)}; const root = document.querySelector('${screen}'), box = root.getBoundingClientRect();
        root.scrollTop = 0; const top = root.querySelector('h2').getBoundingClientRect().top >= box.top; root.scrollTop = root.scrollHeight;
        return { top, bottom: root.querySelector('p').getBoundingClientRect().bottom <= box.bottom + 1, side: root.scrollWidth <= root.clientWidth,
          cards: [...root.querySelectorAll('button')].every(node => node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1) }; })()`);
      assert.deepEqual(fit, { top: true, bottom: true, side: true, cards: true }, `${locale} fits at ${width}x${height}`);
    }
    win.setContentSize(1450, 900);
  }
  // The cards lie below the strip that drags the window, with the sidebar or without.
  await evaluate(require('./window-drag'));
  for (const width of [1450, 360]) {
    win.setContentSize(width, 420); await waitFor(`innerWidth === ${width}`, 'window size');
    for (const button of ['.wb-sidebar-hide', '.wb-sidebar-show']) {
      await evaluate(`document.querySelector('${button}').click()`); await settle(50);
      assert.deepEqual(await evaluate(`__reach('${screen}')`), { count: 2, missed: [] }, `both cards get their click at ${width}`);
    }
  }
  win.setContentSize(1450, 900);
  await settle(50);
  assert.equal((await saved()).startChoice, 'pending', 'changing the language does not answer');
  await evaluate(`document.querySelector('${screen}').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await shown('Escape does not answer');

  // Left without picking: asked again, also after a project was added meanwhile.
  await reload();
  await shown('asked again on the next run');
  setWorkspaces([{ name: 'Added', path: process.cwd() }]);
  await reload();
  await shown('a project added before the choice changes nothing');
  setWorkspaces([]);

  // How it moves: the first picture stands still; the choice goes as a picture and the next screen comes in part after part, or at once with less motion.
  const { debugger: cdp } = win.webContents;
  cdp.attach('1.3');
  for (const [value, expected] of [['no-preference', [0, 1, true]], ['reduce', [0, 0, false]]]) {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    for (const mode of ['chat', 'terminal']) {
      await fresh();
      const seen = await evaluate(`(() => { const canvas = document.querySelector('#wbCanvas'), own = () => [...canvas.querySelectorAll('*')].filter(node => node.getAnimations().some(item => !item.transitionProperty && item.effect.getTiming().iterations !== Infinity)).length;
        const seen = [own()]; ${card(mode)}.click(); seen.push([...document.body.children].filter(item => item.shadowRoot && item.inert).length, own() > 1); return seen; })()`);
      assert.deepEqual(seen, expected, `${mode}, ${value}: ${JSON.stringify(seen)}`);
      await idle();
    }
  }
  // The sidebar beside it slides whole.
  await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await fresh();
  await require('./sidebar-edge')({ evaluate, win, name: 'first run' });
  await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }); cdp.detach();

  // Chat, by keyboard. The next run does not ask.
  await fresh();
  win.webContents.focus();
  await evaluate(`${card('chat')}.focus()`);
  for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Enter' });
  await waitFor(visible(start), 'Enter on the chat card opens the new-chat screen');
  await waitFor(`document.activeElement === document.querySelector('${start} textarea')`, 'its message box has the focus');
  assert.deepEqual(await pressed(), { terminal: 'false', chat: 'true' });
  assert.equal(manager.list().length, 0, 'chat opens no shell');
  await reload();
  await hidden('not asked again after chat');
  assert.equal((await state()).viewMode, 'chat');

  // Terminal, clicked again and again: one shell. Saved in the same moment.
  await fresh();
  const atOnce = await evaluate(`(() => { const node = ${card('terminal')}; node.click(); const value = JSON.parse(localStorage.getItem('${KEY}')); node.click(); node.click(); ${`document.querySelector('[data-workspace-mode=terminal]').click();`} return [value.viewMode, 'startChoice' in value]; })()`);
  assert.deepEqual(atOnce, ['terminal', false], 'the choice is saved at once');
  await waitFor('Boolean(WhiteboxWorkspace.getState().activeId)', 'the first terminal');
  await idle(); await settle(300);
  now = await state();
  assert.deepEqual([now.viewMode, now.sessions.length, manager.list().length], ['terminal', 1, 1], 'exactly one terminal');
  await waitFor(`document.querySelector('#wbCanvas .wb-pane')?.contains(document.activeElement)`, 'the terminal has the focus');
  assert.deepEqual(await pressed(), { terminal: 'true', chat: 'false' });
  await reload();
  await hidden('not asked again after terminal');
  assert.deepEqual([(await state()).viewMode, manager.list().length], ['terminal', 1]);

  // Quit right after the click, while the terminal is still opening.
  await fresh();
  creation.hold(true);
  await evaluate(`${card('terminal')}.click()`);
  await reload();
  creation.hold(false);
  await hidden('an immediate restart does not ask again');
  assert.equal((await state()).viewMode, 'terminal');

  // The first terminal fails: the choice stays, the error shows and the button opens one.
  await fresh();
  creation.reject(true);
  await evaluate(`${card('terminal')}.click()`);
  await waitFor(`${visible('#wbError')} && ${visible('#wbCanvas .wb-empty [data-action=new]')}`, 'the error and the open button');
  await settle(200);
  assert.deepEqual([(await saved()).viewMode, 'startChoice' in await saved(), manager.list().length], ['terminal', false, 0], 'the choice is kept and nothing retries');
  creation.reject(false);
  await evaluate('document.querySelector("#wbCanvas .wb-empty [data-action=new]").click()');
  await waitFor('Boolean(WhiteboxWorkspace.getState().activeId)', 'the button opens the terminal');
  await idle();
  assert.equal(manager.list().length, 1);

  // The switch at the top is the same choice.
  await fresh();
  await evaluate('document.querySelector("[data-workspace-mode=terminal]").click()');
  await waitFor('Boolean(WhiteboxWorkspace.getState().activeId)', 'the switch opens the first terminal');
  await idle();
  assert.equal(manager.list().length, 1);
  await fresh();
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  await waitFor(visible(start), 'the switch opens the new-chat screen');
  await hidden('and closes the choice');

  // A new chat, or a terminal opened by code (scripts/packaged-update-button.js), answers it as chat.
  await fresh();
  await evaluate('document.querySelector("[data-action=new-independent]").click()');
  await waitFor(visible(start), 'a new chat closes the choice');
  await choiceSaved('a new chat persists the completed choice');
  await fresh();
  await evaluate('WhiteboxWorkspace.createTerminal().then(() => true)');
  await hidden('createTerminal() closes the choice');
  now = await state();
  assert.deepEqual([now.viewMode, Boolean(now.activeId), manager.list().length], ['chat', true, 1]);
  await choiceSaved('createTerminal() persists the completed choice');
  // Even a save that still says "pending" does not ask over a live terminal.
  const pending = `(() => { const value = JSON.parse(localStorage.getItem('${KEY}')); value.startChoice = 'pending'; localStorage.setItem('${KEY}', JSON.stringify(value)); })()`;
  await reload(pending);
  await hidden('a live terminal is never covered');
  assert.equal((await state()).viewMode, 'chat');

  // Profiles that are not new: never asked, and the mode is what it was before this screen.
  for (const [name, entries, mode] of [
    ['a chat-first profile without the mark', { [KEY]: '{"version":2,"viewMode":"chat","spaces":[]}' }, 'chat'],
    ['a workspace saved before the modes', { [KEY]: '{"version":2,"spaces":[]}' }, 'terminal'],
    ['a damaged save', { [KEY]: '{' }, 'chat'],
    ['Whitebox 1.7', { [OLDER]: '{"version":2}' }, 'chat'],
    ['LoadToAgent 1.6', { 'loadtoagent:dashboard-preferences:v2': '{"version":2}' }, 'chat'],
  ]) {
    await fresh(entries);
    await hidden(`${name}: not asked`);
    assert.equal((await state()).viewMode, mode, `${name}: mode unchanged`);
    await settle(50);
    assert.equal('startChoice' in await saved(), false, `${name}: no mark`);
  }
  setWorkspaces([{ name: 'Older project', path: process.cwd() }]);
  await fresh();
  await hidden('projects without a saved workspace: not asked');
  assert.equal((await state()).viewMode, 'chat');
  setWorkspaces([]);
  console.log('PASS first-run choice: new profiles only, asked until answered, chat and terminal, one shell, failure, switch, createTerminal, languages, sizes and older profiles');
}

module.exports = { run };
