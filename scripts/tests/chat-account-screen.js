'use strict';
// The Claude account picker in the real renderer (renderer/chat-accounts.js):
// the new-chat screen. Main's side is tested in chat-accounts.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const profile = (id, name, extra = {}) => ({ id, name, folder: name ? `~/.claude-${name}` : '~/.claude', isDefault: !name, hidden: false, available: true, plan: 'max', ...extra });
const MAIN = profile('aaaaaaaaaaaa', ''), WORK = profile('bbbbbbbbbbbb', 'work');
const OUT = profile('cccccccccccc', 'out', { available: false, reason: 'login-required' }), HIDDEN = profile('dddddddddddd', 'secret', { hidden: true });
const usage = profiles => ({ providers: { codex: { available: false }, claude: { available: true, updatedAt: new Date().toISOString(), profiles } } });

// A value as code for the page.
const literal = value => JSON.stringify(value).replace(/[<>/\u2028\u2029]/gu, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
// Hidden or shown as Settings › 연결 does it, where this app has that setting; the usage
// answer's own field alone where it does not.
const hide = (evaluate, id, hidden) => evaluate(`Promise.resolve(window.whitebox.setClaudeProfileHidden?.(${literal(id)}, ${hidden})).then(() => true)`);

async function run({ evaluate, waitFor, win, fixture, reload, setUsage, signIn }) {
  const json = literal, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const start = '#wbCanvas > .wb-chat-start', control = `document.querySelector('${start} [data-chat-control=account]')`, menu = `document.querySelector('${start} .wb-chat-menu')`;
  const shots = process.env.WHITEBOX_ACCOUNT_SHOTS;
  const capture = async name => { if (!shots) return; await pause(900); win.webContents.invalidate(); await win.webContents.capturePage(); await pause(150); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const shown = `Boolean(${control} && !${control}.hidden)`, text = `${control}.querySelector('span').textContent`;
  const accounts = async profiles => { setUsage(usage(profiles)); await evaluate('window.WhiteboxUsage.refresh(undefined, { now: true })'); };
  const rows = () => evaluate(`[...${menu}.querySelectorAll('[role=menuitemradio]')].map(row => [row.dataset.chatRow, row.innerText.replace(/\\s*\\n\\s*/g, ' | '), row.getAttribute('aria-checked')])`);
  const send = async words => {
    const before = fixture.starts.length;
    await evaluate(`(() => { const input = document.querySelector('${start} textarea'); input.focus(); input.value = ${json(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    for (let tries = 0; fixture.starts.length === before && tries < 60; tries++) await pause(50);
    return fixture.starts.at(-1);
  };

  // One account, or one left after hiding: the screen is as it was.
  await hide(evaluate, HIDDEN.id, true);
  for (const profiles of [[MAIN], [MAIN, HIDDEN]]) {
    setUsage(usage(profiles)); await reload();
    await waitFor(`document.querySelector('${start}') && window.WhiteboxUsage.data()`, 'the start screen and the accounts');
    await pause(100);
    assert.equal(await evaluate(shown), false, 'nothing to choose from, no picker');
  }
  // Several: the default one is used until another is picked. A folder without the hidden setting is offered.
  const { hidden: _hidden, ...older } = WORK;
  await accounts([MAIN, older, OUT, HIDDEN]);
  await waitFor(shown, 'the account picker');
  assert.equal(await evaluate(text), '기본 프로필');
  await evaluate(`${control}.click()`);
  assert.deepEqual(await rows(), [[MAIN.id, '기본 프로필 | ~/.claude', 'true'], [WORK.id, 'work | ~/.claude-work', 'false'],
    [OUT.id, 'out | 다시 로그인해야 쓸 수 있어요 · 누르면 로그인 터미널이 열려요', 'false']], 'the hidden one is not offered');
  await capture('new-chat-picker-dark');
  await evaluate("WhiteboxTheme.setTheme('light')"); await capture('new-chat-picker-light'); await evaluate("WhiteboxTheme.setTheme('dark')");
  // Codex has no Claude account.
  await evaluate(`${menu}.querySelector('[data-chat-row="${WORK.id}"]').click()`);
  assert.equal(await evaluate(text), 'work');
  await evaluate(`document.querySelector('${start} input[value=codex]').click()`);
  assert.equal(await evaluate(shown), false, 'not for Codex');
  await evaluate(`document.querySelector('${start} input[value=claude]').click()`);
  // Remembered, and sent with the start.
  await reload(); await waitFor(shown, 'the picker after a reload');
  assert.equal(await evaluate(text), 'work', 'the last choice is remembered');
  fixture.failNext({ code: 'ACCOUNT_NOT_FOUND', message: 'gone' });
  assert.equal((await send('첫 질문')).account, WORK.id);
  await waitFor(`document.querySelector('${start} textarea')?.value === '첫 질문'`, 'a refused start gives the words back');
  assert.match(await evaluate(`document.querySelector('${start}').innerText`), /고른 Claude 계정의 폴더를 찾을 수 없어요/u);
  // Its folder is gone: the default one again, and nothing is named that is not here.
  await accounts([MAIN, OUT, profile('eeeeeeeeeeee', 'other')]);
  await waitFor(`${text} === '기본 프로필'`, 'back to the default account');
  const lost = `(node => node.hidden ? '' : node.textContent)(document.querySelector('${start} .wb-start-lost'))`;
  assert.match(await evaluate(lost), /지난번에 고른 Claude 계정을 쓸 수 없어서 ‘기본 프로필’/u, 'and that is said');
  // Not while the accounts are read, nor when they cannot be.
  await accounts([]); assert.equal(await evaluate(lost), '');
  // One whose limits cannot be known can be picked, but is never picked by itself.
  const GATE = profile('ffffffffffff', 'gate', { available: false, reason: 'limits-unknown' });
  await accounts([{ ...MAIN, available: false, reason: 'login-required' }, GATE]);
  await waitFor(shown, 'a picker without an account in use');
  assert.equal(await evaluate(text), '기본 프로필');
  await evaluate(`${control}.click()`); await evaluate(`${menu}.querySelector('[data-chat-row="${GATE.id}"]').click()`);
  assert.deepEqual([await evaluate(text), await evaluate(lost)], ['gate', '']);
  await accounts([MAIN, WORK, GATE]); await evaluate(`${control}.click()`); await evaluate(`${menu}.querySelector('[data-chat-row="${WORK.id}"]').click()`);
  await accounts([MAIN, OUT, profile('eeeeeeeeeeee', 'other')]);
  // A signed-out one opens its sign-in and is not chosen.
  await evaluate(`${control}.click()`); await evaluate(`${menu}.querySelector('[data-chat-row="${OUT.id}"]').click()`);
  for (let tries = 0; !signIn.calls.length && tries < 60; tries++) await pause(50);
  assert.equal(signIn.calls.at(-1)?.profileId, OUT.id);
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("whitebox:workspace:v2")).chatAccount'), WORK.id, 'the choice is as it was');
  await hide(evaluate, HIDDEN.id, false);
  console.log('PASS Claude account picker on the new-chat screen: hidden with one account and for Codex, hidden profiles left out, remembered, fallback, sign-in');
}

module.exports = { run, usage, hide, MAIN, WORK, OUT, HIDDEN, literal };
