'use strict';
// The app-wide 터미널/채팅 mode and the new-chat start screen in the real
// renderer. Terminals are real PTYs; main's start jobs (src/chatStart.js, tested
// in chat-start.js) are played by this fixture, so each phase can be held.
const assert = require('node:assert/strict');
const path = require('node:path');

const LEVELS = ['low', 'medium', 'high', 'max'];
const FAST = { id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: 'Opus 5.5' };
const TIER = times => ({ id: 'priority', label: 'Fast', times, moreUsage: true });
const MODELS = {
  claude: [{ id: 'sonnet', label: 'Sonnet', efforts: LEVELS, ultracode: true, defaultEffort: 'medium', speeds: [] }, { id: 'opus', label: 'Opus', efforts: LEVELS, ultracode: true, defaultEffort: 'medium', speeds: [FAST] }, { id: 'haiku', label: 'Haiku', efforts: [], defaultEffort: '', speeds: [] }],
  codex: [{ id: 'gpt-a', label: 'GPT A', efforts: ['low', 'odd'], defaultEffort: 'low', speeds: [] }, { id: 'gpt-b', label: 'GPT B', efforts: ['low', 'high', 'ultra', 'persistent'], defaultEffort: 'low', speeds: [TIER('2'), { id: 'ultrafast', label: 'Ultrafast', times: '', moreUsage: true }] }],
};
const may = (...ids) => ids.map(id => ({ id, danger: id === 'bypass' }));
const PERMISSIONS = { claude: may('plan', 'ask', 'edits', 'auto', 'bypass'), codex: may('plan', 'read-only', 'ask', 'auto', 'bypass') };
const READY = [{ id: 'claude', label: 'Claude', available: true, reason: 'ready', models: MODELS.claude, efforts: LEVELS, ultracode: true, defaultEffort: 'medium', speeds: [], codeMode: true, permissions: PERMISSIONS.claude, defaultPermission: 'ask' },
  { id: 'codex', label: 'Codex', available: true, reason: 'ready', models: MODELS.codex, efforts: ['low', 'high'], defaultEffort: '', speeds: [TIER('')], codeMode: false, permissions: PERMISSIONS.codex, defaultPermission: '' }];

function createFixture({ manager, profile }) {
  const jobs = new Map(), live = new Map(), starts = [];
  let providers = READY;
  let failure = null, hold = null;
  return {
    jobs, starts,
    setProviders(value) { providers = value; },
    failNext(value) { failure = value; },
    holdNext() { let release; hold = new Promise(resolve => { release = resolve; }); return () => { hold = null; release(); }; },
    phase(id, change) { Object.assign(jobs.get(id), change); },
    // The AI is up and main delivered the message: the same id is now a chat job.
    deliver(id) {
      const job = jobs.get(id);
      live.set(job.targetId, { provider: job.provider, providerPid: 4242 });
      Object.assign(job, { operation: 'chat', state: 'running', blocked: undefined, sentAt: Date.now(), expectedCreationId: job.start.creationId, expectedProviderPid: 4242, expectedProvider: job.provider });
    },
    exitAi(terminalId) { live.delete(terminalId); },
    async collaboration(payload) {
      if (payload.operation === 'chat-providers') return { providers };
      if (payload.operation === 'chat-start-cancel') { const job = jobs.get(payload.id); Object.assign(job, { state: 'stopped', code: 'CANCELLED', returnText: true }); return { ok: true, job }; }
      if (payload.operation === 'chat-start') {
        starts.push(payload);
        if (hold) await hold;
        if (failure) { const value = failure; failure = null; return { ok: false, id: payload.id, returnText: true, ...value }; }
        const creationId = `workspace:chat:${payload.id}`;
        const terminal = await manager.create({ type: process.platform === 'win32' ? 'powershell' : 'shell', cwd: payload.cwd, cols: 100, rows: 30, creationId });
        const job = { id: payload.id, operation: 'chat-start', state: 'opening', provider: payload.provider, request: payload.message, targetId: terminal.id, start: { creationId, cwd: payload.cwd, model: payload.model || '', effort: payload.effort || '', speed: payload.speed || '', codeMode: payload.codeMode === true, ...(payload.permission ? { permission: payload.permission } : {}) } };
        jobs.set(payload.id, job);
        return { ok: true, id: payload.id, job, terminal };
      }
      if (payload.operation !== 'sync') return { ok: true };
      return { jobs: [...jobs.values()], connected: [], panels: (payload.groups || []).map(group => ({ ...group, members: group.members.map(member => ({ ...member, ...(live.get(member.id) || {}), activity: { state: 'idle', ...(live.get(member.id) || {}) } })) })) };
    },
    review: () => ({ state: 'shell' }),
    older: () => ({ messages: [], older: null }),
    conversation(payload) {
      const job = [...jobs.values()].find(item => item.targetId === payload.id && item.operation === 'chat');
      if (!job || !live.has(payload.id)) return { available: false, reason: 'provider' };
      const at = new Date(job.sentAt).toISOString();
      return { available: true, provider: job.provider, providerPid: 4242, revision: job.id, working: false, liveFrom: 'u', older: null,
        messages: [{ id: 'u', role: 'user', text: job.request, timestamp: at }, { id: 'a', role: 'assistant', text: `ANSWER ${job.request}`, timestamp: at }] };
    },
    profile,
  };
}

async function run({ evaluate, waitFor, manager, win, fixture, reload }) {
  const json = value => JSON.stringify(value);
  const start = '#wbCanvas > .wb-chat-start', box = `document.querySelector('${start} textarea')`;
  const pressed = mode => evaluate(`document.querySelector('[data-workspace-mode=${mode}]').getAttribute('aria-pressed')`);
  const visible = selector => `(() => { const node = document.querySelector(${json(selector)}); return Boolean(node && node.getClientRects().length); })()`;
  const type = text => evaluate(`(() => { const input = ${box}; input.focus(); input.value = ${json(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const enter = (options = {}) => evaluate(`${box}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...${json(options)} }))`);
  const state = () => evaluate('JSON.stringify(WhiteboxWorkspace.getState())').then(JSON.parse);
  const saved = () => evaluate('localStorage.getItem("whitebox:workspace:v2")').then(value => JSON.parse(value || '{}'));
  const canvasText = () => evaluate('document.querySelector("#wbCanvas").innerText');
  const settle = ms => new Promise(resolve => setTimeout(resolve, ms));

  // First run: chat, no shell, the start screen with its box focused.
  assert.equal((await state()).viewMode, 'chat', 'a first run starts in chat mode');
  assert.equal(manager.list().length, 0, 'chat mode opens no shell by itself');
  await waitFor(visible(start), 'the start screen');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${start} [data-start-provider]')].map(label => [label.querySelector('svg')?.dataset.logo, label.textContent.trim()])`), [['claude', 'Claude'], ['codex', 'Codex']], 'each AI has its mark');
  await waitFor(`document.activeElement === ${box}`, 'the message box has focus');
  assert.equal(await pressed('chat'), 'true');
  assert.equal(await evaluate('document.querySelector("#wbSpaces .wb-project-add span").textContent'), '새 채팅');
  assert.match(await evaluate('document.querySelector("#wbNewHint").textContent'), /새 채팅/u);

  // Both modes can be chosen with no terminal, and terminal mode keeps its words.
  await evaluate('document.querySelector("[data-workspace-mode=terminal]").click()');
  await waitFor('Boolean(document.querySelector("#wbCanvas .wb-empty [data-action=new]"))', 'terminal mode shows its own empty screen');
  assert.equal(await evaluate('document.querySelector("#wbSpaces .wb-project-add span").textContent'), '새 패널');
  assert.match(await evaluate('document.querySelector("#wbNewHint").textContent'), /터미널 추가/u);
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  await waitFor(visible(start), 'chat is chosen with no terminal on screen');
  await settle(50);
  assert.equal((await saved()).viewMode, 'chat', 'the mode is saved');
  // An attached picture opens large here too; Escape closes it without leaving the screen.
  await require('./chat-image-preview')({ evaluate, waitFor, win, root: start });
  assert.equal(await evaluate(visible(start)), true);

  // An AI that is not installed cannot be picked and says why.
  fixture.setProviders([{ id: 'claude', label: 'Claude', available: true, reason: 'ready' }, { id: 'codex', label: 'Codex', available: false, reason: 'not-installed' }]);
  await evaluate(`document.querySelector('${start} [data-start-recheck]')?.click(); window.dispatchEvent(new Event('focus'))`);
  await reload();
  await waitFor(`document.querySelector('${start} input[value=codex]')?.disabled === true`, 'a missing AI is disabled');
  assert.match(await evaluate(`document.querySelector('${start} .wb-start-note').textContent`), /Codex가 설치되어 있지 않아요/u);
  fixture.setProviders(READY);
  await evaluate(`document.querySelector('${start} [data-start-recheck]').click()`);
  await waitFor(`!document.querySelector('${start} input[value=codex]').disabled`, 'checking again enables it');
  await evaluate(`document.querySelector('${start} input[value=codex]').click()`);
  await settle(50);
  assert.equal((await saved()).chatProvider, 'codex', 'the chosen AI is remembered');

  // The controls of the message box: each AI's own, every one with its own menu or a plain on/off.
  const control = name => `document.querySelector('${start} [data-chat-control=${name}]')`, menu = `document.querySelector('${start} .wb-chat-menu')`;
  const controls = () => evaluate(`Object.fromEntries([...document.querySelectorAll('${start} .wb-chat-bar [data-chat-control]')].filter(node => !node.hidden).map(node => [node.dataset.chatControl, node.textContent]))`);
  const press = name => evaluate(`${control(name)}.click()`);
  const rows = async name => { await press(name); const found = await evaluate(`[...${menu}.querySelectorAll('[role=menuitemradio]')].map(row => [row.dataset.chatRow, row.innerText.replace(/\\s*\\n\\s*/g, ' | ')])`); await key(menu, 'Escape'); return found; };
  const turnFast = async on => { await press('options'); await evaluate(`${menu}.querySelector('[data-chat-row=fast]').click()`); if (on) await evaluate(`${menu}.querySelector('[data-chat-row=fast-on]').click()`); await key(menu, 'Escape'); };
  const codeMode = async () => { await choose('options', 'codeMode'); await key(menu, 'Escape'); };
  const choose = async (name, id) => { await press(name); await evaluate(`${menu}.querySelector('[data-chat-row="${id}"]').click()`); };
  const pick = id => evaluate(`document.querySelector('${start} input[value=${id}]').click()`);
  const key = (node, value) => evaluate(`${node}.dispatchEvent(new KeyboardEvent('keydown', { key: ${json(value)}, bubbles: true, cancelable: true }))`);
  const costly = name => evaluate(`${control(name)}.classList.contains('is-costly')`);
  const shown = (name, text) => waitFor(`${control(name)} && !${control(name)}.hidden && ${control(name)}.textContent === ${json(text)}`, `${name}: ${text}`);
  const extras = sent => Object.fromEntries(['model', 'effort', 'speed', 'codeMode', 'fast', 'permission'].filter(name => name in sent).map(name => [name, sent[name]]));
  assert.equal(await evaluate(`document.querySelectorAll('${start} select, ${start} input[type=checkbox]').length`), 0, 'no browser form controls');
  assert.deepEqual(await controls(), { model: '기본 모델', effort: '추론 강도', options: '속도' }, 'Codex: its speeds are the options, no code mode');
  assert.deepEqual(await rows('effort'), [['', '기본'], ['low', '낮음'], ['high', '높음']], 'an unknown default has its own row');
  await choose('model', 'gpt-b');
  assert.deepEqual(await rows('effort'), [['', '낮음 기본'], ['high', '높음'], ['ultra', 'Ultra | 작업을 나눠 동시에 처리해요 | 사용량이 많이 들어요'], ['persistent', 'Persistent | 오래 걸리는 작업을 계속해요']], 'a known default is marked on its level');
  assert.deepEqual(await rows('options'), [['speed:', '표준'], ['speed:priority', 'Fast | 2배 빠름 · 사용량이 더 들어요'], ['speed:ultrafast', 'Ultrafast | 사용량이 더 들어요']]);
  // By keyboard: open, move, pick; Escape closes the menu only. The focus stays on the button.
  await evaluate(`${control('effort')}.focus()`); await key(control('effort'), 'ArrowDown');
  await waitFor(`document.activeElement === ${menu} && ${control('effort')}.getAttribute('aria-expanded') === 'true'`, 'the menu has the focus');
  await key(menu, 'ArrowDown'); await key(menu, 'ArrowDown'); await key(menu, 'Escape');
  assert.deepEqual(await evaluate(`[${menu}.matches(':popover-open'), Boolean(document.querySelector('${start}')), document.activeElement === ${control('effort')}, ${control('effort')}.textContent]`), [false, true, true, '추론 낮음'], 'Escape picks nothing');
  await key(control('effort'), 'ArrowDown'); await key(menu, 'ArrowDown'); await key(menu, 'ArrowDown'); await key(menu, 'Enter');
  assert.equal(await evaluate(`document.activeElement === ${control('effort')}`), true, 'Enter picks and goes back to the button');
  assert.equal(fixture.starts.length, 0, 'and sends nothing');
  await choose('options', 'speed:priority');
  assert.equal(await evaluate(`document.activeElement === ${box}`), true, 'a mouse pick goes back to the text');
  assert.deepEqual(await controls(), { model: 'GPT B', effort: 'Ultra', options: 'Fast' });
  assert.deepEqual([await costly('model'), await costly('effort'), await costly('options')], [false, true, true], 'what costs more is in the accent');
  // A level or speed the new model lacks is dropped, and does not come back by itself.
  await choose('model', 'gpt-a');
  assert.deepEqual(await controls(), { model: 'GPT A', effort: '추론 낮음' });
  assert.deepEqual(await rows('effort'), [['', '낮음 기본'], ['odd', 'odd']], 'an unknown level shows as it is');
  await choose('model', 'gpt-b');
  assert.deepEqual(await controls(), { model: 'GPT B', effort: '추론 낮음', options: '속도' });
  await choose('effort', 'ultra'); await choose('options', 'speed:priority');
  // Claude: Fast is on or off and belongs to Opus. Nothing above its cost line moves.
  await pick('claude');
  assert.deepEqual(await controls(), { options: '옵션', model: '기본 모델', effort: '추론 보통' }, 'one AI\'s choices are not the other\'s');
  await choose('model', 'sonnet');
  const top = () => evaluate(`document.querySelector('${start} h2').getBoundingClientRect().top + ':' + document.querySelector('${start} form').getBoundingClientRect().top`);
  const still = await top();
  // It costs money, so a press asks first and says so; two presses change nothing.
  await press('options'); await evaluate(`${menu}.querySelector('[data-chat-row=fast]').click()`);
  assert.deepEqual(await evaluate(`(button => [button.getAttribute('role'), ${control('options')}.classList.contains('is-costly'), button.innerText, document.getElementById(button.getAttribute('aria-describedby')).textContent])(${menu}.querySelector('[data-chat-row=fast-on]'))`), ['menuitem', false, 'Fast 켜기', 'Fast는 Opus 5.5로 실행되고, 요금제와 별도로 추가 사용량 요금이 들어요.'], 'one press does not turn it on');
  const fastRow = () => evaluate(`(row => [row.getAttribute('role'), row.getAttribute('aria-checked'), row.getAttribute('aria-expanded'), row.classList.contains('is-active')])(${menu}.querySelector('[data-chat-row=fast]'))`);
  assert.deepEqual(await fastRow(), ['menuitemcheckbox', 'false', 'true', true], 'its switch stays off, with the question open under it');
  // Nor the text beside the button, the second click of a double click, or Enter once more.
  await evaluate(`${menu}.querySelector('.wb-chat-confirm p').click(); ${menu}.querySelector('[data-chat-row=fast-on]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))`);
  await key(menu, 'Enter');
  assert.deepEqual([await fastRow(), await evaluate(`Boolean(${menu}.querySelector('[data-chat-row=fast-on]'))`)], [['menuitemcheckbox', 'false', 'false', true], false], 'the same press closes the question');
  await key(menu, 'Escape');
  assert.deepEqual([(await controls()).model, await costly('options')], ['Sonnet', false]);
  await turnFast(true);
  assert.deepEqual([(await controls()).model, (await controls()).options, await costly('options')], ['Opus 5.5', 'Fast', true], 'Fast is named on the closed button, with the model it runs on');
  assert.match(await evaluate(`document.querySelector('${start} .wb-start-cost').innerText`), /Opus 5\.5로 실행되고.*추가 사용량 요금/u);
  assert.equal(await top(), still, 'the cost line moves nothing above it');
  await turnFast(false);
  assert.deepEqual([(await controls()).model, await costly('options'), await evaluate(`document.querySelector('${start} .wb-start-cost').hidden`)], ['Sonnet', false, true], 'off at once, and back to the model from before');
  // The same by keyboard: open the question, down to its button, and on.
  await press('options'); await key(menu, 'Enter'); await key(menu, 'ArrowDown'); await key(menu, 'Enter');
  assert.deepEqual([await costly('options'), await fastRow()], [true, ['menuitemcheckbox', 'true', null, true]], 'Fast by keyboard: its switch is seen to move');
  await key(menu, 'Escape'); assert.equal(await evaluate(`document.activeElement === ${control('options')}`), true);
  // Both on, in the narrowest window: each has its picture, inside the button. The resize closes an open menu a frame later.
  const wide = win.getContentSize(), frames = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await codeMode(); win.setContentSize(360, 720); await waitFor('innerWidth === 360', 'the narrowest window'); await frames();
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${start} [data-chat-control]:not([hidden])')].filter(button => { const box = button.getBoundingClientRect(); return [...button.querySelectorAll('svg')].some(icon => { const at = icon.getBoundingClientRect(); return at.width && (at.left < box.left || at.right > box.right); }); }).map(button => button.dataset.chatControl)`), [], 'every picture is inside its button');
  assert.equal(await evaluate(`${control('options')}.querySelectorAll('svg').length`), 3, 'both that are on, and the arrow');
  win.setContentSize(...wide); await waitFor(`innerWidth === ${wide[0]}`, 'the window as before'); await frames(); await codeMode();
  await turnFast(false);
  await turnFast(true); await choose('model', 'haiku');
  assert.deepEqual([await costly('options'), 'effort' in await controls()], [false, false], 'Haiku has neither');
  await choose('model', 'opus');
  assert.equal(await costly('options'), false, 'Fast does not come back by itself');
  // The AI's own default goes by its name, once, at its place in the list.
  const keepOpus = await saved();
  fixture.setProviders([{ ...READY[0], defaultModel: { id: 'opus', label: 'Opus 5.6' }, speeds: [FAST] }, { ...READY[1], defaultModel: { id: '', label: 'GPT Z' } }]);
  await reload(); await pick('claude'); await shown('model', 'Opus 5.6');
  assert.deepEqual(await rows('model'), [['sonnet', 'Sonnet'], ['', 'Opus 5.6 기본'], ['haiku', 'Haiku']]);
  await turnFast(true); assert.deepEqual([(await controls()).model, await costly('options')], ['Opus 5.5', true], 'Fast from the default'); await turnFast(false);
  await pick('codex'); assert.deepEqual((await rows('model'))[0], ['', 'GPT Z 기본'], 'one outside the list comes first');
  fixture.setProviders(READY);
  await reload(`localStorage.setItem('whitebox:workspace:v2', ${json(JSON.stringify(keepOpus))})`); await pick('claude'); await shown('model', 'Opus');
  // Ultracode is a switch beside the level; its menu stays open and shows it move.
  await choose('effort', 'high'); await choose('effort', 'ultracode');
  assert.deepEqual(await evaluate(`[${menu}.matches(':popover-open'), ${menu}.querySelector('[data-chat-row=ultracode]').getAttribute('aria-checked'), ${control('effort')}.textContent]`), [true, 'true', '추론 높음 · Ultracode']);
  await evaluate(`${menu}.querySelector('[data-chat-row=ultracode]').click()`); assert.equal((await controls()).effort, '추론 높음');
  await evaluate(`${menu}.querySelector('[data-chat-row=ultracode]').click()`); await key(menu, 'Escape'); await codeMode();
  await pick('codex');
  await settle(50);
  assert.deepEqual((await saved()).chatModels, { claude: 'opus', codex: 'gpt-b' }, 'each AI keeps its own model');
  assert.deepEqual((await saved()).chatOptions, { claude: { effort: 'high', ultracode: true, codeMode: true, permission: '' }, codex: { effort: 'ultra', ultracode: false, codeMode: false, permission: '' } }, 'and its own options, but never the speed');
  await reload();
  await shown('effort', 'Ultra');
  assert.deepEqual(await controls(), { model: 'GPT B', effort: 'Ultra', options: '속도' }, 'a reload keeps them, at the standard speed');
  await pick('claude');
  assert.deepEqual([(await controls()).effort, (await controls()).options], ['추론 높음 · Ultracode', '코드 모드']);
  await pick('codex');
  // A list that cannot be read keeps the model and holds the options back; a list without the model means the default.
  const codexModels = models => fixture.setProviders([READY[0], { ...READY[1], models }]);
  codexModels([]); await reload(); await shown('model', 'gpt-b');
  await press('model'); await waitFor(`${menu}.innerText.includes('불러오지 못했어요')`, 'an unreadable list says so'); await key(menu, 'Escape');
  assert.deepEqual(await controls(), { model: 'gpt-b' }, 'and keeps the model alone');
  codexModels([MODELS.codex[0]]); await reload(); await shown('effort', '추론 강도');
  assert.deepEqual(await controls(), { model: '기본 모델', effort: '추론 강도', options: '속도' }, 'a model no longer offered is the default, without its level');
  // Saved values that are not ours are ignored.
  fixture.setProviders(READY);
  await reload(`(() => { const key = 'whitebox:workspace:v2', saved = JSON.parse(localStorage.getItem(key)); saved.chatOptions = { claude: { speed: 'fast' }, codex: { effort: 7, speed: 'priority', fast: true } }; localStorage.setItem(key, JSON.stringify(saved)); })()`);
  await shown('effort', '추론 낮음');
  assert.deepEqual(await controls(), { model: 'GPT B', effort: '추론 낮음', options: '속도' }, 'invalid options are the defaults, and a speed saved by an earlier version is not used');
  await choose('effort', 'ultra'); await choose('options', 'speed:priority');
  await pick('claude'); await choose('effort', 'high'); await codeMode(); await pick('codex');

  // What the AI may do: each AI's own, on the closed button, and the CLI's own settings unless one is picked.
  const permission = () => evaluate(`[${control('permission')}.hidden ? null : ${control('permission')}.textContent, ${control('permission')}.classList.contains('is-danger')]`);
  const lost = () => evaluate(`(node => node.hidden ? '' : node.textContent)(document.querySelector('${start} .wb-start-lost'))`);
  assert.deepEqual(await permission(), ['CLI 설정 따름', false], 'Codex: its settings do not say');
  assert.deepEqual((await rows('permission')).map(([id, words]) => [id, words.split(' | ')[0]]), [['', 'CLI 설정 따름'], ['plan', '계획만 세우기'], ['read-only', '읽기만'], ['ask', '필요할 때 묻기'], ['auto', '자동 검토'], ['bypass', '권한 우회']]);
  // Each permission has a picture of its own, the same one in the menu and on the button.
  const drawn = () => evaluate(`${control('permission')}.querySelector('svg').innerHTML`);
  const pictures = async () => { await press('permission'); const found = await evaluate(`[...${menu}.querySelectorAll('[data-chat-row]')].map(row => [row.dataset.chatRow, row.querySelector('.wb-chat-lead svg').innerHTML])`); await key(menu, 'Escape'); return found; };
  const codexPictures = await pictures();
  assert.equal(new Set(codexPictures.map(item => item[1])).size, 6);
  for (const [id, picture] of [...codexPictures.slice(1), codexPictures[0]]) { await choose('permission', id); assert.equal(await drawn(), picture, `the picture of ${id || 'the CLI settings'}`); }
  await choose('permission', 'bypass');
  assert.deepEqual(await permission(), ['권한 우회', true], 'bypassing is seen without opening the menu');
  assert.match(await evaluate(`${control('permission')}.getAttribute('aria-label')`), /권한 · 권한 우회/u);
  await press('permission'); assert.match(await evaluate(`${menu}.querySelector('[data-danger]').innerText`), /샌드박스도 없이/u, 'and what it means is said there'); await key(menu, 'Escape');
  await pick('claude');
  assert.deepEqual(await permission(), ['CLI 설정 · 항상 묻기', false], 'one AI\'s permission is not the other\'s');
  assert.match((await rows('permission'))[0][1], /항상 묻기.*폴더 설정에 따라 다를 수 있어요/u);
  { const found = await pictures(); assert.equal(new Set(found.map(item => item[1])).size, 6); assert.equal(await drawn(), found.find(item => item[0] === 'ask')[1], 'the settings\' own permission, where it is known'); }
  await choose('permission', 'plan'); await settle(50);
  assert.deepEqual([(await saved()).chatOptions.claude.permission, (await saved()).chatOptions.codex.permission], ['plan', 'bypass']);
  await reload(); await shown('permission', '계획만 세우기');
  // While the list is not there the choice stands, whatever else is changed; nothing is said to be gone.
  const withPermissions = (permissions, defaultPermission = '') => fixture.setProviders([{ ...READY[0], permissions, defaultPermission }, READY[1]]);
  withPermissions(undefined); await reload(); await shown('permission', '계획만 세우기');
  await choose('effort', 'low'); await choose('effort', 'high'); await settle(50);
  assert.deepEqual([await lost(), (await saved()).chatOptions.claude.permission], ['', 'plan']);
  withPermissions([]); await reload(); await shown('model', 'Opus');
  assert.deepEqual([(await permission())[0], await lost()], [null, ''], 'nothing to choose: no control');
  await settle(50); assert.equal((await saved()).chatOptions.claude.permission, 'plan', 'and the choice waits');
  // One this Claude does not have: the CLI's settings, and that is said until another is picked.
  withPermissions(may('ask', 'bypass'), 'bypass'); await reload(); await shown('permission', 'CLI 설정 · 권한 우회');
  assert.deepEqual([(await permission())[1], /계획만 세우기.*CLI 설정을 따라요/u.test(await lost())], [true, true], 'settings that bypass are marked too');
  await choose('permission', 'ask'); assert.deepEqual([await lost(), await permission()], ['', ['항상 묻기', false]]);
  // Codex's Plan mode is only an instruction: with settings that bypass, it is marked as they are.
  for (const usual of ['bypass', '']) {
    fixture.setProviders([READY[0], { ...READY[1], defaultPermission: usual }]); await reload(); await pick('codex'); await choose('permission', 'plan');
    assert.deepEqual(await permission(), ['계획만 세우기', Boolean(usual)], `Codex plans, and its settings say "${usual}"`);
  }
  await choose('permission', 'bypass'); withPermissions(may('ask', 'bypass'), 'bypass'); await reload(); await pick('claude');
  fixture.setProviders(READY); await reload(); await shown('permission', '항상 묻기'); await choose('permission', '');
  await pick('codex'); await choose('options', 'speed:priority');

  // Enter while a syllable is composed does not send. A refused start gives the words back.
  await type('첫 요청\n"둘째" 줄');
  await enter({ isComposing: true });
  assert.equal(fixture.starts.length, 0, 'Enter during composition is not a send');
  fixture.failNext({ code: 'PROVIDER_NOT_FOUND', error: 'x' });
  await enter();
  await waitFor(`${box}.value === ${json('첫 요청\n"둘째" 줄')} && ${visible(`${start} .wb-start-error`)}`, 'a failed start returns the text with a reason');
  assert.match(await evaluate(`document.querySelector('${start} .wb-start-error').textContent`), /Codex가 설치되어 있지 않아요/u);
  assert.equal((await saved()).chatStarts.length, 0, 'nothing is left to resume');
  assert.deepEqual(await controls(), { model: 'GPT B', effort: 'Ultra', options: 'Fast' }, 'a failed start keeps the model and options');

  // Sent: the message shows at once, and the terminal is never seen before the chat.
  await evaluate(`(() => { window.__flash = 0; const look = () => { const pane = document.querySelector('#wbCanvas .wb-pane'); if (pane && !pane.classList.contains('is-chat')) window.__flash++; window.__look = requestAnimationFrame(look); }; look(); })()`);
  const release = fixture.holdNext();
  await enter();
  await waitFor(`(document.querySelector('${start} .wb-chat-log')?.innerText || '').includes('둘째')`, 'the message shows before the terminal exists');
  assert.match(await canvasText(), /Codex 준비 중/u);
  release();
  await waitFor(`Boolean(document.querySelector('#wbCanvas .wb-pane.is-chat .is-pending[data-state=starting]'))`, 'the chat takes over in the same place');
  const first = fixture.starts.at(-1), firstJob = fixture.jobs.get(first.id), id = firstJob.targetId;
  assert.equal(first.provider, 'codex'); assert.deepEqual(extras(first), { model: 'gpt-b', effort: 'ultra', speed: 'priority', permission: 'bypass' }, 'what was chosen is sent, and nothing else'); assert.equal(first.message, '첫 요청\n"둘째" 줄'); assert.match(first.id, /^[a-f0-9-]{36}$/u); assert(path.isAbsolute(first.cwd));
  assert.equal(await evaluate(`document.querySelector('[data-instance="${id}"] .wb-provider-chip').dataset.provider`), 'codex', 'the sidebar knows its AI already');
  assert.equal(await evaluate(`Boolean(document.querySelector('[data-instance="${id}"] .wb-provider-chip svg[data-logo=codex]'))`), true, 'and shows that AI\'s mark');

  // A trust question sends the person to the terminal; the chat returns once delivered.
  fixture.phase(first.id, { state: 'needs-user', blocked: { kind: 'trust', question: '' } });
  await waitFor(visible('#wbCanvas .wb-chat-notice [data-chat-terminal-view]'), 'the trust question is pointed out');
  assert.match(await evaluate('document.querySelector("#wbCanvas .wb-chat-notice").innerText'), /이 폴더를 믿어도/u);
  assert.equal(await evaluate('window.__flash'), 0, 'the terminal never flashed');
  await evaluate('cancelAnimationFrame(window.__look); document.querySelector("#wbCanvas [data-chat-terminal-view]").click()');
  await waitFor('!document.querySelector("#wbCanvas .wb-pane").classList.contains("is-chat")', 'the terminal is shown to answer');
  fixture.phase(first.id, { state: 'preparing', blocked: undefined });

  // A reload in the middle draws the start again and never asks for it twice.
  const asked = fixture.starts.length;
  await reload();
  await waitFor(`Boolean(document.querySelector('#wbCanvas .wb-pane.is-chat .is-pending[data-state=starting]'))`, 'the start is still shown after a reload');
  await settle(1500);
  assert.equal(fixture.starts.length, asked, 'a reload does not send again');
  fixture.deliver(first.id);
  await waitFor(`(document.querySelector('#wbCanvas .wb-chat-log')?.innerText || '').includes('ANSWER') && !document.querySelector('#wbCanvas .is-pending')`, 'the conversation follows');
  assert.equal((await saved()).chatStarts.length, 0);

  // The pane's own button still changes that pane only, and the choice survives a reload.
  await evaluate(`document.querySelector('[data-chat-terminal="${id}"]').click()`);
  assert.equal((await state()).viewMode, 'chat');
  assert.deepEqual([await pressed('chat'), await pressed('terminal')], ['false', 'false'], 'a mixed screen lights neither');
  await reload();
  await settle(1500);
  assert.equal(await evaluate('document.querySelector("#wbCanvas .wb-pane").classList.contains("is-chat")'), false, 'the pane keeps its terminal view');
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  await waitFor('document.querySelector("#wbCanvas .wb-pane").classList.contains("is-chat")', 'the switch turns it back');
  // The AI exits to its shell: the terminal shows, as before.
  fixture.exitAi(id);
  await waitFor('!document.querySelector("#wbCanvas .wb-pane").classList.contains("is-chat")', 'a pane whose AI ended shows its shell');

  // Shortcut, sidebar buttons: the start screen, not a shell. Escape goes back.
  const count = manager.list().length, modifier = process.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true };
  const opens = async (action, label) => {
    await evaluate(action); await waitFor(visible(start), label);
    assert.equal(manager.list().length, count, `${label}: no shell`);
    await evaluate(`${box}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await waitFor('Boolean(document.querySelector("#wbCanvas .wb-pane"))', `${label}: Escape goes back`);
  };
  await opens(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, ...${json(modifier)} }))`, 'the shortcut');
  await opens('document.querySelector("#wbSpaces [data-new-panel]").click()', 'a project\'s button');
  await opens('document.querySelector("#wbSpaces [data-add-panel-terminal]").click()', 'a panel\'s button');

  // A panel's own button splits that panel with the new chat, and the group of panes stays on screen.
  await evaluate('document.querySelector("#wbSpaces [data-add-panel-terminal]").click()');
  await waitFor(visible(start), 'the panel\'s start screen');
  // The defaults send nothing extra.
  assert.deepEqual(await controls(), { model: 'GPT B', effort: 'Ultra', options: '속도' }, 'the speed of the last chat is not carried over');
  await choose('model', ''); await choose('effort', ''); await choose('permission', '');
  await type('나란히'); await enter();
  await waitFor('document.querySelectorAll("#wbCanvas .wb-pane").length === 2 && document.querySelectorAll("#wbCanvas .wb-pane.is-chat").length === 1', 'the new chat opens beside the panel\'s terminal');
  fixture.jobs.get(fixture.starts.at(-1).id).start.codeModeState = 'unavailable';
  fixture.deliver(fixture.starts.at(-1).id);
  await waitFor('document.querySelector("#wbError").innerText.includes("코드 모드를 쓸 수 없어서")', 'code mode that could not be turned on is said');
  await waitFor('(document.querySelector("#wbCanvas .wb-pane.is-chat")?.innerText || "").includes("ANSWER 나란히")', 'and answers there');

  assert.deepEqual(extras(fixture.starts.at(-1)), {}, 'the defaults are left to the CLI');

  // Outside any project: a chat of its own there. Cancelling returns the text.
  await evaluate('document.querySelector("[data-action=new-independent]").click()');
  await waitFor(visible(start), 'the independent section\'s button');
  // Claude's own options. The late failure below gives its AI and model back.
  await pick('claude'); await type('독립 요청'); await enter();
  await waitFor('WhiteboxWorkspace.getState().standalone.tabs.length === 1 && Boolean(document.querySelector("#wbCanvas [data-chat-start-cancel]"))', 'the chat opens outside the projects');
  await evaluate('document.querySelector("#wbCanvas [data-chat-start-cancel]").click()');
  await waitFor(`${visible(start)} && ${box}.value === '독립 요청'`, 'cancelling gives the text back');

  // A start that fails later (the AI did not come up) gives the text back once, also after a reload.
  await enter();
  await waitFor('Boolean(document.querySelector("#wbCanvas .is-pending[data-state=starting]"))', 'started again');
  const failed = fixture.starts.at(-1);
  assert.notEqual(failed.id, first.id);
  fixture.phase(failed.id, { state: 'failed', code: 'LAUNCH_FAILED', error: 'x', returnText: true });
  await waitFor(`${visible(start)} && ${box}.value === '독립 요청'`, 'a late failure gives the text back');
  assert.deepEqual([failed.provider, extras(failed), await controls()], ['claude', { model: 'opus', effort: 'high', codeMode: true }, { options: '코드 모드', model: 'Opus', effort: '추론 높음' }], 'with its AI and options');
  assert.match(await evaluate(`document.querySelector('${start} .wb-start-error').textContent`), /켜지지 않았어요/u);
  await settle(2200);
  assert.equal(await evaluate(`${box}.value`), '독립 요청', 'and only once');

  // An unknown delivery never invites a resend. With no list at all, a start still works.
  fixture.setProviders(READY.map(({ id, label, available, reason }) => ({ id, label, available, reason, models: [] })));
  await evaluate(`document.querySelector('${start} [data-start-recheck]').click()`); await shown('model', 'opus');
  await enter();
  await waitFor('Boolean(document.querySelector("#wbCanvas .is-pending[data-state=starting]"))', 'a third start');
  const unknown = fixture.starts.at(-1);
  assert.deepEqual(extras(unknown), { model: 'opus' }, 'options that cannot be checked are not sent');
  fixture.setProviders(READY);
  // Code mode's first use asks in the terminal.
  fixture.phase(unknown.id, { state: 'needs-user', blocked: { kind: 'question', question: '' } });
  await waitFor(visible('#wbCanvas .wb-chat-notice [data-chat-terminal-view]'), 'a question before the start leads to the terminal');
  fixture.deliver(unknown.id);
  fixture.phase(unknown.id, { state: 'interrupted', code: 'DELIVERY_UNKNOWN', returnText: false });
  await waitFor('Boolean(document.querySelector("#wbCanvas .is-pending[data-state=failed]"))', 'the unknown delivery is shown');
  assert.equal(await evaluate('document.querySelector("#wbCanvas [data-chat-retry]")'), null, 'no resend button');

  // Narrow window, both themes: nothing runs off the side.
  await evaluate('document.querySelector("[data-action=new-independent]").click()');
  for (const width of [1000, 640, 360]) {
    win.setContentSize(width, 720);
    await waitFor(`innerWidth === ${width}`, 'narrow window');
    const fits = await evaluate(`(() => { const node = document.querySelector('${start}'); return node.scrollWidth <= node.clientWidth && [...node.querySelectorAll('.wb-start-context > :not([hidden])')].every((item, at, all) => { const a = item.getBoundingClientRect(); return a.left >= node.getBoundingClientRect().left && a.right <= node.getBoundingClientRect().right + .5 && all.slice(at + 1).every(other => { const b = other.getBoundingClientRect(); return a.right <= b.left + .5 || a.bottom <= b.top + .5; }); }); })()`);
    assert(fits, `the start screen fits at ${width}px`);
  }
  win.setContentSize(360, 420);
  await waitFor('innerWidth === 360 && innerHeight === 420', 'a small window');
  // The resize event itself comes with a later frame, and it closes an open menu.
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await press('effort'); await waitFor(`document.activeElement === ${menu}`, 'the menu in a small window');
  assert(await evaluate(`(() => { const box = ${menu}.getBoundingClientRect(), row = ${menu}.querySelector('.is-active').getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && ${menu}.scrollWidth <= ${menu}.clientWidth && ${menu}.contains(document.elementFromPoint(row.left + 20, row.top + 10)); })()`), 'nothing cuts the menu');
  // The window is dragged by the strip above the canvas; a menu that reaches it still gets its clicks.
  await evaluate(require('./window-drag'));
  const reach = await evaluate("__reach('.wb-chat-menu:popover-open')");
  assert(reach.count && !reach.missed.length, `every row of the menu gets its click: ${JSON.stringify(reach)}`);
  const stripPoint = await evaluate(`(() => {
    const strip = document.querySelector('.window-drag').getBoundingClientRect();
    return { x: Math.max(1, Math.floor(strip.right) - 10), y: Math.min(8, Math.floor(strip.height / 2)) };
  })()`);
  const dragAtStrip = () => evaluate(`__dragAt(${stripPoint.x}, ${stripPoint.y})`);
  assert.equal(await dragAtStrip(), false, 'a press above the canvas reaches the page while the menu is open');
  await key(menu, 'Escape');
  assert.equal(await dragAtStrip(), process.platform !== 'linux', 'and moves the window again after it');
  win.setContentSize(1450, 900);

  // An existing workspace saved before this setting keeps terminal mode, its
  // terminals and its per-terminal views.
  const before = (await state()).sessions.length;
  await reload(`(() => { const key = 'whitebox:workspace:v2', saved = JSON.parse(localStorage.getItem(key)); delete saved.viewMode; delete saved.chatProvider; delete saved.chatModels; delete saved.chatOptions; delete saved.chatStarts;
    saved.chatModes = saved.chatModes.filter(item => item.mode === 'chat'); localStorage.setItem(key, JSON.stringify(saved)); })()`);
  const old = await state();
  assert.equal(old.viewMode, 'terminal', 'an existing workspace stays in terminal mode');
  assert.equal(old.sessions.length, before, 'and keeps its terminals');
  assert((await saved()).chatModes.some(item => item.mode === 'chat'), 'and its chat views');
  await require('./start-motion')({ evaluate, waitFor, manager, win, fixture, reload });
  console.log('PASS app-wide chat mode and new-chat start screen: first run, provider, model and option choice, sending, trust, reload, cancel, failures, sidebar and migration');
}

module.exports = { createFixture, run };
