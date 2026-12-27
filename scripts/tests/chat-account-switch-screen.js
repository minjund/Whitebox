'use strict';
// Another Claude account for a running chat, from the button to the notice: the
// real renderer, collaboration, terminal and conversation reader around a stand-in
// Claude (claude-stub.js). Main's side alone is tested in chat-account-switch.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const OPERATIONS = { sync: 'sync', 'chat-providers': 'chatProviders', 'chat-start': 'chatStart', 'chat-start-cancel': 'chatStartCancel', 'chat-send': 'chatSend', 'chat-settings': 'chatSettings', 'chat-setting': 'chatSetting',
  'chat-account-plan': 'accountPlan', 'chat-account-switch': 'accountSwitch', 'chat-account-back': 'accountBack', 'chat-account-reopen': 'accountReopen', 'chat-respond': 'chatRespond', 'chat-stop': 'chatStop' };

function createFixture({ manager, profile, createTerminal }) {
  const root = path.join(profile, 'accounts'), { ProcessMonitor } = require('../../src/processMonitor'), { stubApp } = require('./claude-stub-app');
  Object.assign(manager, { rawWriteDeliverySupported: () => true });
  const stub = stubApp({ root, manager, monitor: new ProcessMonitor({ scanTtlMs: 150 }), directory: path.join(profile, 'terminal-collaboration'), createTerminal });
  // The shells of this run see the temporary home only; no start file of this computer's owner runs.
  for (const file of ['.zshrc', '.bash_profile', '.bashrc']) fs.writeFileSync(path.join(stub.home, file), `PS1='test %% '\nexport PATH='${stub.bin}':"$PATH"\n`);
  Object.assign(process.env, { HOME: stub.home, ZDOTDIR: stub.home, PATH: stub.env.PATH });
  delete process.env.CLAUDE_CONFIG_DIR; delete process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR;
  require('electron').ipcMain.handle('attention:hook-questions', () => []);
  let main = stub.make();
  return { ...stub, calls: [], restart() { main = stub.make(); }, get app() { return main.app; },
    async collaboration(payload) {
      if (payload.operation !== 'sync') this.calls.push(payload);
      return main.app[OPERATIONS[payload.operation]](payload);
    },
    conversation: payload => main.reader.read(payload), older: payload => main.reader.older(payload), review: () => ({ state: 'shell' }) };
}

async function run({ evaluate, waitFor: look, win, fixture, reload, setUsage }) {
  const { usage, hide, literal: json } = require('./chat-account-screen'), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const { ids, dirs } = fixture, profile = (id, name, extra = {}) => ({ id, name, folder: name ? `~/.claude-${name}` : '~/.claude', isDefault: !name, hidden: false, available: true, plan: 'max', ...extra });
  const MAIN = profile(ids.standard, ''), WORK = profile(ids.work, 'work'), OUT = profile(ids.out, 'out', { available: false, reason: 'login-required' });
  const pane = '#wbCanvas .wb-chat', $ = selector => `document.querySelector('${pane} ${selector}')`, control = $('[data-chat-control=account]'), menu = $('.wb-chat-menu');
  const waitFor = async (expression, label) => { try { await look(expression, label); } catch (error) { throw new Error(`${error.message}\n${await evaluate(`document.querySelector('#wbCanvas').innerText`)}\n${json(fixture.app.switches.store.all().at(-1))}`); } };
  const shots = process.env.WHITEBOX_ACCOUNT_SHOTS;
  const capture = async name => { if (!shots) return; for (const theme of ['light', 'dark']) { await evaluate(`WhiteboxTheme.setTheme('${theme}')`); await pause(900); win.webContents.invalidate(); await win.webContents.capturePage(); await pause(150); fs.writeFileSync(path.join(shots, `${name}-${theme}.png`), (await win.webContents.capturePage()).toPNG()); } };
  const accounts = async profiles => { setUsage(usage(profiles)); await evaluate('window.WhiteboxUsage.refresh(undefined, { now: true })'); };
  const write = (words, box = $('textarea')) => evaluate(`(() => { const input = ${box}; input.focus(); input.value = ${json(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
  const log = () => evaluate(`${$('.wb-chat-log')}.innerText`), says = text => `${$('.wb-chat-log')}?.innerText.includes(${json(text)})`;
  const chip = `(${control} && !${control}.hidden ? ${control}.querySelector('span').textContent : null)`, told = `(${$('.wb-chat-account')}?.innerText || '')`;
  const free = () => waitFor(`${control} && !${control}.hidden && ${control}.getAttribute('aria-disabled') !== 'true' && !${control}.disabled`, 'the account can be changed');
  const open = async (account = '') => { await free(); await evaluate(`${control}.click()`); if (account) await evaluate(`${menu}.querySelector('[data-chat-row="${account}"]').click()`); };
  // An answer is on the screen a moment before the app's next look ends its message; until then a change is refused, as it should be.
  const idle = async () => {
    const running = () => [...fixture.app.jobs.values()].filter(job => ['opening', 'launching', 'preparing', 'starting', 'sending', 'running'].includes(job.state));
    for (const end = Date.now() + 15_000; running().length; await pause(50)) if (Date.now() > end) throw new Error(`a message never ended: ${json(running())}`);
  };
  const go = async account => { await idle(); await open(account); await waitFor(`${menu}.querySelector('[data-chat-row=go]')`, 'the page that asks'); await evaluate(`${menu}.querySelector('[data-chat-row=go]').click()`); };
  const asked = () => Object.values(dirs).flatMap(dir => fs.readdirSync(path.join(dir, 'projects'), { recursive: true }).filter(file => file.endsWith('.jsonl')).map(file => path.join(dir, 'projects', file)))
    .map(file => [file, fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(row => row.type === 'user').map(row => row.message.content)]);
  const language = locale => evaluate(`(() => { const list = document.querySelector('#wbLanguage'); list.value = '${locale}'; list.dispatchEvent(new Event('change', { bubbles: true })); })()`).then(() => pause(300));
  const notices = () => evaluate(`[...document.querySelectorAll('${pane} .wb-chat-divider.is-switched')].map(node => node.innerText.trim())`);

  setUsage(usage([MAIN, WORK, OUT])); await reload();
  await waitFor(`document.querySelector('#wbCanvas > .wb-chat-start textarea') && window.WhiteboxUsage.data()`, 'the start screen');
  await waitFor(`!document.querySelector('.wb-chat-start input[value=claude]').disabled`, 'Claude is there');
  await write('첫 질문', `document.querySelector('.wb-chat-start textarea')`);
  await waitFor(says('reply 1 from .claude'), 'the first answer');

  // The button names the account in use; the page says what the change means before anything happens.
  await waitFor(`${chip} === '기본 프로필'`, 'the account in use'); await open();
  assert.deepEqual(await evaluate(`[...${menu}.querySelectorAll('[data-chat-row]')].map(row => [row.dataset.chatRow, row.getAttribute('aria-checked') === 'true'])`), [[ids.standard, true], [ids.work, false], [ids.out, false]]);
  await capture('running-chat-picker');
  await evaluate(`${menu}.querySelector('[data-chat-row="${ids.work}"]').click()`);
  await waitFor(`${menu}.querySelector('[data-chat-row=go]')`, 'the page that asks');
  assert.match(await evaluate(`${menu}.innerText`), /지금까지의 대화 전체가 work 계정으로 전달되고, 그 계정의 사용량을 써요/u);
  await capture('running-chat-confirm');
  assert.equal(fixture.calls.some(call => call.operation === 'chat-account-switch'), false, 'nothing was changed yet');
  await idle();
  await evaluate(`${menu}.querySelector('[data-chat-row=go]').click()`);
  await waitFor(`${told}.includes('work 계정으로 바꾸는 중')`, 'the change is shown');
  // Written meanwhile: it waits here and goes to the other account, once.
  await write('둘째 질문'); await waitFor(says('계정을 바꾸고 나서 보낼게요'), 'it says what it waits for');
  await capture('running-chat-changing');
  await waitFor(says('reply 2 from .claude-work'), 'the other account answers with the conversation');
  await waitFor(`${chip} === 'work' && !${told}`, 'the other account is named');
  const line = ['Claude 계정을 기본 프로필에서 work로 바꿨어요'];
  await waitFor(`document.querySelectorAll('${pane} .wb-chat-divider.is-switched').length === 1`, 'the notice');
  assert.deepEqual(await notices(), line);
  const words = await log(), at = text => words.indexOf(text);
  assert.ok(at('첫 질문') >= 0 && at('reply 1 from .claude') < at(line[0]) && at(line[0]) < at('둘째 질문') && at('둘째 질문') < at('reply 2'), words);
  assert.deepEqual(asked().map(([, texts]) => texts).sort((a, b) => a.length - b.length), [['첫 질문'], ['첫 질문', '둘째 질문']], 'sent once, and the first transcript is as it was');
  await capture('running-chat-notice');
  // The same after the app was closed and opened again, in each language.
  fixture.restart(); await reload(); await waitFor(`document.querySelectorAll('${pane} .wb-chat-divider.is-switched').length === 1 && ${chip} === 'work'`, 'the notice after a restart');
  assert.deepEqual(await notices(), line);
  for (const [locale, expected] of [['en', /^Claude account changed from Default profile to work$/u], ['zh-CN', /^Claude 账号已从 .+ 更换为 work$/u]]) {
    await language(locale); await open(ids.standard);
    await waitFor(`${menu}.querySelector('[data-chat-row=go]')`, `the page in ${locale}`);
    assert.match((await notices())[0], expected);
    assert.doesNotMatch(await evaluate(`${menu}.innerText + ${control}.title + ${control}.innerText + ${json((await notices())[0])}`), /[가-힣]/u, `no Korean left in ${locale}`);
    await evaluate(`${menu}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))`);
  }
  await language('ko');

  // Hidden in Settings, and still the one this chat runs on: it keeps working and its name.
  await hide(evaluate, ids.work, true); await accounts([MAIN, { ...WORK, hidden: true }, OUT]); await waitFor(`${chip} === 'work'`, 'a hidden account in use'); await open();
  assert.deepEqual(await evaluate(`[...${menu}.querySelectorAll('[data-chat-row]')].map(row => row.dataset.chatRow)`), [ids.work, ids.standard, ids.out]);
  await evaluate(`${menu}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))`);
  await hide(evaluate, ids.work, false);
  // Nothing else to choose: no button.
  await accounts([WORK]); await waitFor(`${chip} === null`, 'no button with one account');
  await accounts([MAIN, WORK, OUT]); await free();

  // The other account's Claude does not start: back on this one, the message is kept and not sent by itself.
  fixture.set('standard', { crashes: true }); await go(ids.standard);
  await write('셋째 질문'); await waitFor(says('계정을 바꾸지 못해서 아직 보내지 않았어요'), 'the message is kept');
  assert.match(await evaluate(told), /work 계정으로 계속해요/u); assert.equal(await evaluate(chip), 'work');
  await capture('running-chat-failed');
  await evaluate(`${$('[data-chat-send-anyway]')}.click()`); await waitFor(says('reply 3 from .claude-work'), 'sent when the person says so');
  assert.equal(asked().flatMap(([, texts]) => texts).filter(text => text === '셋째 질문').length, 1);
  assert.equal(await evaluate(told), ''); assert.equal((await notices()).length, 1, 'no notice for a change that did not happen');

  // Claude asks about the account: the person's to answer, in the terminal.
  fixture.set('standard', { question: 'account' }); await go(ids.standard);
  await waitFor(`${told}.includes('다른 계정에서 이어도 되는지 묻고 있어요') && ${$('[data-chat-account=terminal]')}`, 'the question is announced');
  await capture('running-chat-question');
  // Given up: the account in use goes on.
  await evaluate(`${$('[data-chat-account=back]')}.click()`); await waitFor(`${chip} === 'work' && ${told}.includes('바꾸지 않기로')`, 'back without an answer');
  await go(ids.standard); await waitFor($('[data-chat-account=back]'), 'asked again');
  const choice = `[...document.querySelectorAll('${pane} .wb-chat-notice button')].find(item => item.innerText.includes('Copy it to this account'))`;
  await waitFor(choice, 'the question itself, with its answers'); await evaluate(`${choice}.click()`);
  await waitFor(`${chip} === '기본 프로필' && !${told}`, 'back on the default account');
  await write('넷째 질문'); await waitFor(says('reply 4 from .claude'), 'the default account goes on');
  assert.deepEqual(await notices(), [...line, 'Claude 계정을 work에서 기본 프로필로 바꿨어요']);

  // Neither starts: the chat stays, says so, and offers the way back.
  fixture.set('work', { crashes: true }); fixture.set('standard', { crashes: true }); await go(ids.work);
  await look($('[data-chat-account=reopen]'), '').catch(() => {}); // Both get their time to start.
  await waitFor($('[data-chat-account=reopen]'), 'the way back');
  await capture('running-chat-reopen');
  fixture.set('standard', {}); await evaluate(`${$('[data-chat-account=reopen]')}.click()`);
  await waitFor(`${chip} === '기본 프로필' && !${$('[data-chat-account=reopen]')}`, 'opened again');
  await write('다섯째 질문'); await waitFor(says('reply 5 from .claude'), 'and the conversation goes on');
  assert.equal((await notices()).length, 2);
  console.log('PASS another Claude account for a running chat: picker, what it means, waiting message, notice after a restart, languages, hidden account, failures, question, reopening');
}

module.exports = { createFixture, run };
