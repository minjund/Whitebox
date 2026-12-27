'use strict';
// Account usage limits in the real renderer: Settings › 연결 in every state, and
// the chat gauge of a Claude terminal on another profile or an unknown one.
// The answers are fixtures in the shape of api.providerUsage().
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HOUR = 3600000, MINUTE = 60000;
const later = ms => new Date(Date.now() + ms).toISOString();
const value = (usedPercent, ms = 3 * HOUR + 20 * MINUTE) => ({ usedPercent, resetsAt: later(ms) });
const profile = (name, extra = {}) => ({ id: `id-${name || 'default'}`, name, folder: name ? `~/.claude-${name}` : '~/.claude', isDefault: !name,
  available: true, loading: false, stale: false, reason: '', updatedAt: later(0), shortWindow: value(12), weekly: value(37, 3 * 24 * HOUR), ...extra });
const unreadable = (name, reason) => profile(name, { available: false, reason, updatedAt: '', shortWindow: null, weekly: null });
const answer = (profiles, { loading = false, codex } = {}) => ({ providers: {
  claude: { available: true, shortWindow: value(99), weekly: value(99), profiles, profilesLoading: loading },
  codex: codex || { available: true, updatedAt: later(0), shortWindow: value(5), weekly: value(61, 2 * 24 * HOUR) } } });
const manyProfiles = () => answer([
  profile(''),
  profile('pb1', { stale: true, reason: 'token-expired', updatedAt: later(-3 * HOUR), shortWindow: value(72), weekly: value(93, 24 * HOUR) }),
  profile('pb2', { stale: true, reason: 'token-expired', updatedAt: later(-50 * HOUR), shortWindow: value(88, -HOUR) }),
  unreadable('pb3', 'token-expired'),
  unreadable('pb4', 'credential-unreadable'),
  unreadable('pb5', 'http-429'),
  unreadable('pb6', 'request-failed'),
  profile('pb7', { loading: true, available: false, updatedAt: '', shortWindow: null, weekly: null }),
  profile('pb8', { loading: true, stale: true, updatedAt: later(-12 * MINUTE) }),
  profile('pb9', { shortWindow: value(40, -MINUTE), weekly: null }),
  profile('pb10'),
  profile('ubion', { shortWindow: value(0), weekly: value(100, 5 * 24 * HOUR) }),
], { codex: { available: false, reason: 'usage-not-observed' } });

// Profiles that must sign in again, beside idle ones that must not.
const reloginProfiles = () => answer([
  profile(''),
  profile('pb1', { stale: true, reason: 'login-required', updatedAt: later(-5 * HOUR), shortWindow: value(72), weekly: value(48, 3 * 24 * HOUR) }),
  unreadable('pb4', 'login-required'),
  unreadable('pb5', 'token-expired'),
  profile('pb7', { stale: true, reason: 'token-expired', updatedAt: later(-3 * HOUR) }),
]);

async function run({ evaluate, waitFor, win, manager, fixture, setUsage, usageCalls, signIn }) {
  const reload = async () => { await win.reload(); await waitFor('Boolean(window.WhiteboxWorkspace)', 'workspace after reload'); };
  const openConnections = () => evaluate('document.querySelector("[data-action=settings]").click(); document.querySelector("[data-settings-section=connections]").click()');
  const closeSettings = () => evaluate('document.querySelector("#wbSettings").close()');
  const group = name => `document.querySelector('#wbUsage [data-usage=${name}]')`;
  const rows = () => evaluate(`JSON.stringify([...${group('claude')}.querySelectorAll('.wb-usage-row')].map(row => ({
    name: row.querySelector('strong').textContent, text: row.textContent.replace(/\\s+/g, ' '),
    values: [...row.querySelectorAll('.wb-gauge')].map(gauge => gauge.querySelector('b [aria-hidden]')?.textContent || gauge.querySelector('b').textContent),
    levels: [...row.querySelectorAll('.wb-gauge')].map(gauge => gauge.dataset.level) })))`).then(JSON.parse);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const shots = process.env.WHITEBOX_USAGE_SCREENSHOT_DIR;
  const capture = async name => { if (!shots) return; await pause(400); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  // Claude and Codex are told apart without color: a bordered panel each, one
  // below the other with room between, headed by its mark and name.
  async function checkPanels(label) {
    const panels = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('#wbUsage .wb-usage-group')].map(section => {
      const box = section.getBoundingClientRect(), heading = section.querySelector('h4'), style = getComputedStyle(section);
      return { name: heading.textContent.trim(), labelled: section.getAttribute('aria-labelledby') === heading.id,
        logo: heading.querySelector('.wb-provider-logo')?.dataset.logo, hidden: heading.querySelector('.wb-usage-mark')?.getAttribute('aria-hidden'),
        border: [style.borderTopWidth, style.borderBottomWidth, style.borderTopStyle], top: box.top, bottom: box.bottom }; }))`));
    assert.deepEqual(panels.map(panel => [panel.name, panel.logo, panel.labelled, panel.hidden]), [['Claude', 'claude', true, 'true'], ['Codex', 'codex', true, 'true']], label);
    for (const panel of panels) assert.deepEqual(panel.border, ['1px', '1px', 'solid'], `${label}: ${panel.name} is framed`);
    assert(panels[1].top - panels[0].bottom >= 12, `${label}: the panels are apart`);
  }
  await evaluate("WhiteboxI18n.setLocale('ko'); WhiteboxTheme.setTheme('dark')");

  // One profile.
  setUsage(answer([profile('')]));
  await reload();
  const before = usageCalls();
  await openConnections();
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 1`, 'one profile is listed');
  let [only] = await rows();
  assert.equal(only.name, '기본 프로필');
  assert.deepEqual(only.values, ['12%', '37%']);
  assert.match(only.text, /3시간 (19|20)분 뒤 초기화/u);
  assert.match(only.text, /[23]일 뒤 초기화/u);
  assert.match(await evaluate(`${group('codex')}.textContent`), /5%.*61%/su, 'Codex has its own group');
  assert.equal(usageCalls() - before, 1, 'the page reads the usage once when it opens');
  await checkPanels('one profile');
  await capture('panels-ko-dark');
  await evaluate("WhiteboxTheme.setTheme('light')");
  await capture('panels-ko-light');
  await evaluate("WhiteboxTheme.setTheme('dark')");
  await pause(2500);
  assert.equal(usageCalls() - before, 1, 'a finished answer is not asked for again within a minute');

  // No answer yet, folders still being checked, then none found. The second
  // state is reached by the quick retry, with no reload.
  await closeSettings();
  setUsage(answer([], { loading: true }));
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelector('.wb-usage-empty').textContent === '사용량을 불러오는 중…'`, 'still checking is loading, not "none"');
  setUsage(answer([]));
  await waitFor(`${group('claude')}.querySelector('.wb-usage-empty').textContent === 'Claude 프로필을 찾지 못했어요'`, 'no profile found once the check is done');
  assert.equal(await evaluate(`${group('claude')}.querySelectorAll('.wb-gauge').length`), 0, 'nothing is shown as 0%');
  await checkPanels('no profile');

  // The read itself fails.
  await closeSettings();
  setUsage(new Error('fixture: usage failed'));
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelector('.wb-usage-empty').textContent === '사용량을 읽지 못했어요. 잠시 뒤 다시 읽어요'`, 'a failed read says so');
  assert.equal(await evaluate('document.querySelectorAll("#wbUsage .wb-gauge").length'), 0);

  // Twelve profiles, every state.
  await closeSettings();
  setUsage({ ...manyProfiles(), providers: { ...manyProfiles().providers, claude: { ...manyProfiles().providers.claude, profilesLoading: true } } });
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 12`, 'every profile is listed');
  const by = Object.fromEntries((await rows()).map(row => [row.name, row]));
  assert.deepEqual(by.pb1.values, ['72%', '93%']);
  assert.deepEqual(by.pb1.levels, ['warn', 'high'], 'the chat gauge thresholds');
  assert.match(by.pb1.text, /3시간 전 값 · 한동안 안 써서/u);
  assert.equal(by.pb2.values[0], '–', 'an old value whose window has passed is unknown, not 0%');
  assert.match(by.pb2.text, /2일 전 값/u);
  assert.match(by.pb3.text, /한동안 안 써서 최신 값을 못 읽었어요/u);
  assert.match(by.pb4.text, /로그인은 돼 있는데 로그인 정보를 못 읽었어요/u);
  assert.match(by.pb5.text, /사용량 서버에서 못 읽었어요/u);
  assert.match(by.pb6.text, /사용량 서버에서 못 읽었어요/u);
  assert.match(by.pb7.text, /읽는 중…/u);
  for (const name of ['pb3', 'pb4', 'pb5', 'pb6', 'pb7']) assert.deepEqual(by[name].values, [], `${name} has no numbers`);
  assert.match(by.pb8.text, /12분 전 값 · 읽는 중…/u, 'saved values during the first read are not a failure');
  assert.deepEqual(by.pb9.values, ['0%', '–'], 'a fresh passed window starts over; a missing window has no number');
  assert.match(by.pb9.text, /값 없음/u, 'the missing value is read out');
  assert.deepEqual(by.ubion.values, ['0%', '100%']);
  const page = await evaluate('document.querySelector("#wbUsage").textContent');
  assert.doesNotMatch(page, /http-|429|token-expired|credential-unreadable|usage-not-observed|로그아웃|다시 로그인/u, 'no reason codes and no sign-in demand');
  assert.match(page, /Claude를 그 프로필로 한 번 쓰면 다시 보여요/u);
  assert.match(page, /아직 기록된 사용량이 없어요/u);
  assert.equal(await evaluate(`[...document.querySelectorAll('#wbUsage .wb-gauge-label')].every(label => label.textContent === '5시간' || label.textContent === '주간')`), true, 'each number is labelled for a screen reader');
  await capture('fixture-ko-dark');

  // A refresh keeps the rows, the scroll and the selection, and adds new profiles.
  await evaluate(`window.__usageRow = ${group('claude')}.querySelector('.wb-usage-row'); document.querySelector('#wbSettingsContent').scrollTop = 120`);
  const next = manyProfiles();
  next.providers.claude.profiles.push(profile('zz-new'));
  setUsage(next);
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 13`, 'a profile that appears later is added');
  assert.equal(await evaluate(`window.__usageRow === ${group('claude')}.querySelector('.wb-usage-row')`), true, 'rows are not rebuilt');
  assert.equal(await evaluate('document.querySelector("#wbSettingsContent").scrollTop'), 120, 'the scroll stays');

  // Another page or a closed dialog stops the reads.
  await closeSettings();
  setUsage(answer([], { loading: true }));
  await reload();
  await openConnections();
  await waitFor('document.querySelector("#wbUsage .wb-usage-empty")?.textContent', 'loading again');
  await evaluate('document.querySelector("[data-settings-section=general]").click()');
  await pause(300);
  let calls = usageCalls();
  await pause(3500);
  assert.equal(usageCalls(), calls, 'no reads while another settings page is shown');
  await openConnections();
  await pause(300);
  await closeSettings();
  await pause(300);
  calls = usageCalls();
  await pause(3500);
  assert.equal(usageCalls(), calls, 'no reads after Settings is closed');

  // Narrow window, light theme and the other languages.
  setUsage(manyProfiles());
  for (const [locale, theme, width, name] of [['ko', 'light', 1200, 'fixture-ko-light'], ['en', 'dark', 1200, 'fixture-en-dark'], ['zh-CN', 'light', 1200, 'fixture-zh-light'], ['ko', 'dark', 640, 'fixture-ko-640'], ['en', 'light', 360, 'fixture-en-360']]) {
    win.setContentSize(width, 800);
    await evaluate(`WhiteboxI18n.setLocale('${locale}'); WhiteboxTheme.setTheme('${theme}')`);
    await reload();
    await openConnections();
    await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 12`, `${name} lists the profiles`);
    const geometry = await evaluate(`(() => { const content = document.querySelector('#wbSettingsContent'); return { scroll: content.scrollWidth, client: content.clientWidth,
      clipped: [...content.querySelectorAll('#wbUsage .wb-gauge-reset, #wbUsage .wb-gauge b, #wbUsage .wb-usage-row p')].filter(node => node.scrollWidth > node.clientWidth + 1 && node.clientWidth).map(node => node.textContent) }; })()`);
    assert(geometry.scroll <= geometry.client + 1 && !geometry.clipped.length, JSON.stringify({ name, geometry }));
    await checkPanels(name);
    if (locale !== 'ko') assert.doesNotMatch(await evaluate('document.querySelector("#wbUsage").textContent + document.querySelector("#wbSettingsConnectionsTitle").parentElement.textContent'), /\p{Script=Hangul}/u, `${locale} is fully translated`);
    await capture(name);
    await closeSettings();
  }
  win.setContentSize(1450, 900);
  await evaluate("WhiteboxI18n.setLocale('ko'); WhiteboxTheme.setTheme('dark')");
  console.log('PASS 연결 usage: one and twelve profiles, loading/none/failed/unreadable/expired/old/Codex-unrecorded states, no missing value as 0%, stable rows, late profiles, reads stop when closed, ko/en/zh, light/dark, narrow');

  // A profile that must sign in again says so once, in words, on the line of its
  // button, with or without old values; an idle profile does not.
  setUsage(reloginProfiles());
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 5`, 'the sign-in states are listed');
  const expired = Object.fromEntries((await rows()).map(row => [row.name, row]));
  const marked = () => evaluate(`[...document.querySelectorAll('#wbUsage .wb-usage-row')].filter(row => row.querySelector('.wb-usage-expired')).map(row => row.querySelector('strong').textContent + ':' + row.querySelector('.wb-usage-expired').textContent).join()`);
  assert.equal(await marked(), 'pb1:재로그인 필요,pb4:재로그인 필요');
  assert.deepEqual(expired.pb1.values, ['72%', '48%'], 'old values stay');
  assert.match(expired.pb1.text, /재로그인 필요 · 5시간 전 값/u);
  assert.match(expired.pb4.text, /재로그인 필요/u);
  for (const name of ['pb1', 'pb4']) assert.equal(expired[name].text.split('재로그인 필요').length, 2, 'the state is said once');
  assert.deepEqual(expired.pb4.values, []);
  for (const name of ['pb1', 'pb4']) assert.doesNotMatch(expired[name].text, /한동안|login-required/u);
  for (const name of ['pb5', 'pb7']) {
    assert.match(expired[name].text, /한동안 안 써서/u);
    assert.doesNotMatch(expired[name].text, /로그인|login/u, `${name} is not asked to sign in`);
  }
  const buttons = () => evaluate(`[...document.querySelectorAll('#wbUsage button')].map(button => button.closest('.wb-usage-row').querySelector('strong').textContent + ':' + button.textContent + ':' + button.getAttribute('aria-label') + ':' + button.type).join()`);
  assert.equal(await buttons(), 'pb1:로그인:pb1 프로필 로그인:button,pb4:로그인:pb4 프로필 로그인:button', 'a button on the sign-in rows only');
  // One line per sign-in row: the button beside the state, at the right edge;
  // without values the row is as tall as an idle one; red text stays readable.
  async function checkSignInLines(label, width) {
    const found = JSON.parse(await evaluate(`JSON.stringify((() => {
      const rows = [...document.querySelectorAll('#wbUsage [data-usage=claude] .wb-usage-row')];
      const box = node => node.getBoundingClientRect();
      const named = name => rows.find(row => row.querySelector('strong').textContent === name);
      const light = color => { const [r, g, b] = color.match(/[\\d.]+/g).slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const text = light(getComputedStyle(document.querySelector('#wbUsage .wb-usage-expired')).color), back = light(getComputedStyle(document.querySelector('#wbSettings')).backgroundColor);
      return { contrast: (Math.max(text, back) + .05) / (Math.min(text, back) + .05), heights: [box(named('pb4')).height, box(named('pb5')).height],
        lines: rows.filter(row => row.querySelector('[data-sign-in]')).map(row => { const state = box(row.querySelector('.wb-usage-state')), button = box(row.querySelector('[data-sign-in]'));
          return { centre: Math.abs((state.top + state.bottom) / 2 - (button.top + button.bottom) / 2), beside: state.right <= button.left, edge: Math.abs(box(row).right - button.right), height: button.height }; }) };
    })())`));
    assert(found.contrast >= 4.5, `${label}: contrast ${found.contrast}`);
    for (const line of found.lines) assert(line.centre <= 2 && line.beside && line.edge <= 1 && Math.round(line.height) === 26, `${label}: ${JSON.stringify(line)}`);
    if (width > 700) assert(Math.abs(found.heights[0] - found.heights[1]) <= 1, `${label}: row heights ${found.heights}`);
  }
  await checkSignInLines('ko dark', 1450);
  const foot = `${group('claude')}.querySelector('.wb-usage-foot')`;
  assert.match(await evaluate(`${foot}.textContent`), /^한동안 안 쓴 프로필/u);
  await closeSettings();
  for (const [locale, theme, width, name, mark] of [['ko', 'light', 1200, 'login-design-ko-light', '재로그인 필요'], ['en', 'dark', 1200, 'en-dark', 'Sign in again'], ['zh-CN', 'light', 1200, 'login-design-zh-light', '需要重新登录'], ['ko', 'light', 360, 'ko-360', '재로그인 필요'], ['en', 'dark', 360, 'login-design-en-360', 'Sign in again']]) {
    win.setContentSize(width, 800);
    await evaluate(`WhiteboxI18n.setLocale('${locale}'); WhiteboxTheme.setTheme('${theme}')`);
    await reload();
    await openConnections();
    await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 5`, `${name} lists the profiles`);
    assert.equal(await marked(), `pb1:${mark},pb4:${mark}`);
    assert.equal(await evaluate(`(() => { const content = document.querySelector('#wbSettingsContent'); return content.scrollWidth <= content.clientWidth + 1 && [...content.querySelectorAll('.wb-usage-state, .wb-usage-action button')].every(node => node.getBoundingClientRect().right <= content.getBoundingClientRect().right); })()`), true, `${name} fits`);
    if (locale !== 'ko') assert.doesNotMatch(await evaluate('document.querySelector("#wbUsage").textContent'), /\p{Script=Hangul}/u, `${locale} is fully translated`);
    assert.equal(await evaluate(`[...document.querySelectorAll('#wbUsage button')].map(button => button.textContent).join()`), `${{ ko: '로그인,로그인', en: 'Sign in,Sign in', 'zh-CN': '登录,登录' }[locale]}`);
    await capture(name);
    await checkSignInLines(name, width);
    await closeSettings();
  }
  win.setContentSize(1450, 900);
  await evaluate("WhiteboxI18n.setLocale('ko'); WhiteboxTheme.setTheme('dark')");

  setUsage(answer([profile(''), unreadable('pb4', 'login-required')]));
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 2`, 'no idle profile');
  assert.equal(await evaluate(`${foot}.hidden`), true, 'the idle footer is not shown for a sign-in row');
  await closeSettings();
  console.log('PASS 연결 usage sign-in: marked in words with and without old values, apart from idle rows and their footer, ko/en/zh, light/dark, narrow');

  // The chat gauge shows the profile its terminal runs on.
  setUsage(answer([profile(''), profile('pb4', { shortWindow: value(64), weekly: value(21, 4 * 24 * HOUR) })]));
  await reload();
  await closeSettings();
  const id = await evaluate('WhiteboxWorkspace.getState().activeId');
  const pane = `document.querySelector('#wbCanvas .wb-pane[data-terminal-id="${id}"]')`;
  const line = `${pane}?.querySelector('.wb-chat-usage')`;
  const percents = () => evaluate(`[...${line}.querySelectorAll('.wb-gauge b')].map(node => node.textContent).join(' ')`);
  fixture.claudeProfileId = 'id-pb4';
  if (!fixture.processes.has(id)) await fixture.launch(id, waitFor, 'claude');
  else fixture.setProvider(id, 'claude');
  await waitFor('!document.querySelector("[data-workspace-mode=chat]").disabled', 'the Claude terminal can be read as a chat');
  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  // The terminal may still show what it last read as Codex until the next refresh.
  await waitFor(`${line} && [...${line}.querySelectorAll('.wb-gauge b')].map(node => node.textContent).join(' ') === '20% 64% 21%'`, 'context, 5-hour and weekly of this profile');
  assert.equal(await percents(), '20% 64% 21%', "the terminal's own profile, not the default one");
  assert.match(await evaluate(`${line}.querySelectorAll('.wb-gauge')[1].title`), /pb4/u);
  assert.match(await evaluate(`${line}.getAttribute('aria-label')`), /\(pb4\)/u);
  for (const [unknown, label] of [['id-gateway', 'an id outside the list'], [null, 'no id'], [undefined, 'an absent field']]) {
    fixture.claudeProfileId = 'id-pb4';
    await waitFor(`${line}.querySelectorAll('.wb-gauge').length === 3`, 'the known profile again');
    fixture.claudeProfileId = unknown;
    await waitFor(`${line}.querySelectorAll('.wb-gauge').length === 1`, `${label}: only the context gauge`);
    assert.equal(await percents(), '20%');
    assert.doesNotMatch(await evaluate(`${line}.dataset.text`), /5시간|주간/u, `${label}: no other account's limits`);
  }
  fixture.claudeProfileId = 'id-default';
  await waitFor(`${line}.querySelectorAll('.wb-gauge').length === 3`, 'the default profile when the terminal runs on it');
  assert.equal(await percents(), '20% 12% 37%');
  // Old values of a profile that must sign in again do not look current.
  setUsage(reloginProfiles());
  await reload();
  fixture.claudeProfileId = 'id-pb1';
  if (!await evaluate(`${pane}.classList.contains('is-chat')`)) {
    await waitFor('!document.querySelector("[data-workspace-mode=chat]").disabled', 'the chat view again');
    await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  }
  await waitFor(`${line} && [...${line}.querySelectorAll('.wb-gauge b')].map(node => node.textContent).join(' ') === '20% 72% 48%'`, 'its old values');
  assert.deepEqual(await evaluate(`[...${line}.querySelectorAll('.wb-gauge')].slice(1).map(gauge => [gauge.dataset.stale, /5시간 전 값/.test(gauge.title)])`), [['true', true], ['true', true]], 'marked old, with their age');
  await capture('relogin-chat');
  await evaluate('document.querySelector("[data-workspace-mode=terminal]").click()');
  console.log("PASS chat gauge usage: a non-default profile, the default one, and no account limits for an unknown profile");
  // The button opens one sign-in terminal through the new-terminal path. This runs
  // last: it leaves that terminal open.
  setUsage(reloginProfiles());
  await reload();
  await openConnections();
  await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 5`, 'the sign-in rows');
  await capture('login-design-ko-dark');
  const pb4 = `document.querySelector('#wbUsage [data-sign-in="id-pb4"]')`;
  const count = () => manager.list().length;
  const terminals = count();
  const press = `${pb4}.focus(); ${pb4}.click()`;
  // A failure stays in Settings, says why, and the next press asks for the same terminal.
  signIn.fail = '이 프로필은 지금 로그인할 필요가 없어요.';
  await evaluate(`${press}; ${pb4}.click()`);
  await waitFor(`document.querySelector('#wbUsage [role=alert]')`, 'the reason is shown');
  assert.equal(await evaluate(`document.querySelector('#wbUsage [role=alert]').textContent`), '이 프로필은 지금 로그인할 필요가 없어요.', 'without the IPC prefix');
  await capture('login-design-failure');
  assert.equal(signIn.calls.length, 1, 'a double click is one call');
  assert.equal(await evaluate('document.querySelector("#wbSettings").open'), true, 'Settings stays open');
  assert.equal(count(), terminals);
  assert.equal(await evaluate('document.querySelectorAll("#wbCanvas .wb-pane").length'), 1, 'the unmade pane is taken back');
  assert.equal(await evaluate(`${pb4}.getAttribute('aria-disabled')`), 'false');
  // While pending the button is off but keeps the focus through refreshes.
  signIn.fail = ''; signIn.hold = true;
  await evaluate(press);
  await waitFor(`${pb4}.getAttribute('aria-disabled') === 'true'`, 'disabled while opening');
  // The colors ease over 0.15 s, so wait for them.
  await waitFor(`${pb4}.hasAttribute('data-opening') && !document.querySelector('#wbUsage [data-sign-in="id-pb1"]').hasAttribute('data-opening') && getComputedStyle(${pb4}).backgroundColor === 'rgba(0, 0, 0, 0)'`, 'the pressed button looks opening, not resting');
  await capture('login-design-opening');
  await evaluate(`${pb4}.click()`);
  await pause(1500);
  assert.equal(await evaluate(`document.activeElement === ${pb4}`), true, 'the focus stays on the button');
  assert.equal(signIn.calls.length, 2, 'one call per press');
  assert.equal(signIn.calls[1].creationId, signIn.calls[0].creationId, 'a retry reuses the creation id');
  signIn.release();
  await waitFor('!document.querySelector("#wbSettings").open', 'Settings closes');
  await waitFor('document.querySelectorAll("#wbCanvas .wb-pane").length === 2', 'the terminal is shown');
  assert.equal(count(), terminals + 1, 'one terminal');
  const sent = signIn.calls[1];
  assert.deepEqual(Object.keys(sent).sort(), ['cols', 'creationId', 'cwd', 'profileId', 'rows'], 'only the profile id names the profile');
  assert.equal(sent.profileId, 'id-pb4');
  assert.match(sent.creationId, /^workspace:/u);
  const opened = manager.list().find(item => item.creationId === sent.creationId).id;
  await waitFor(`WhiteboxWorkspace.getState().activeId === '${opened}'`, 'the login terminal is the selected one');
  assert.equal(await evaluate(`document.querySelector('#wbCanvas .wb-pane[data-terminal-id="${opened}"] .wb-pane-title').textContent`), 'pb4 프로필 로그인', 'named after the profile');

  // A refresh under a focused button (its row's age changes) leaves it focused.
  await openConnections();
  await evaluate(`${pb4.replace('pb4', 'pb1')}.focus()`);
  await evaluate(`window.__button = document.activeElement; window.__now = Date.now; Date.now = () => window.__now() + 3600000; true`);
  await pause(1500);
  assert.equal(await evaluate(`document.activeElement === window.__button && /6시간 전 값/.test(window.__button.closest('li').textContent)`), true, 'redrawn around the focused button');
  await evaluate('Date.now = window.__now; true');

  // An in-place language change leaves the same words as a page drawn fresh in
  // that language: every visible text, title and aria-label.
  const texts = selector => evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(selector)}), found = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (!element.getClientRects().length) continue;
      if (node.nodeType === Node.TEXT_NODE) { if (node.data.trim()) found.push(node.data.trim()); }
      else for (const name of ['title', 'aria-label']) if (node.getAttribute(name)) found.push(name + '=' + node.getAttribute(name));
    }
    return found;
  })()`);
  const loginPane = `#wbCanvas .wb-pane[data-terminal-id="${opened}"]`;
  const chooseLanguage = async locale => {
    await evaluate(`document.querySelector('#wbLanguage').value='${locale}'; document.querySelector('#wbLanguage').dispatchEvent(new Event('change', { bubbles: true }))`);
    await waitFor(`document.documentElement.dataset.locale === '${locale}'`, `${locale} chosen`);
  };
  const connectionsTexts = async () => {
    await openConnections();
    await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 5`, 'the sign-in rows');
    const found = await texts('#wbSettings [data-settings-page=connections]');
    await closeSettings();
    return found;
  };
  const switched = {};
  for (const locale of ['en', 'zh-CN']) {
    // Drawn in Korean, then changed where the user changes it: 연결 → 일반 → 연결.
    await openConnections();
    await waitFor(`${group('claude')}.querySelectorAll('.wb-usage-row').length === 5`, 'drawn before the change');
    await evaluate(`document.querySelector('[data-settings-section=general]').click()`);
    await chooseLanguage(locale);
    assert.doesNotMatch(await evaluate(`document.querySelector('#wbUsage').textContent`), /\p{Script=Hangul}/u, `${locale}: the page left behind is translated too`);
    // The terminal's name is read while nothing else has redrawn it.
    const name = await evaluate(`document.querySelector('${loginPane} .wb-pane-title').textContent`);
    await evaluate(`document.querySelector('[data-settings-section=connections]').click()`);
    const page = await texts('#wbSettings [data-settings-page=connections]');
    await closeSettings();
    switched[locale] = { name, page };
    await chooseLanguage('ko');
    assert.equal(await evaluate(`document.querySelector('${loginPane} .wb-pane-title').textContent`), 'pb4 프로필 로그인');
  }
  for (const [locale, name] of [['en', 'Sign in to profile pb4'], ['zh-CN', null]]) {
    await evaluate(`WhiteboxI18n.setLocale('${locale}')`);
    await reload();
    const fresh = await connectionsTexts();
    assert.deepEqual(switched[locale].page, fresh, `${locale}: the switched 연결 page reads like a fresh one`);
    assert.doesNotMatch(switched[locale].name, /\p{Script=Hangul}/u, `${locale}: the sign-in terminal is renamed`);
    if (name) assert.equal(switched[locale].name, name);
    await evaluate("WhiteboxI18n.setLocale('ko')");
    await reload();
  }
  // The chat gauge line changes at once too, not on its 30 second redraw.
  const chatId = id, chatLine = `document.querySelector('#wbCanvas .wb-pane[data-terminal-id="${chatId}"] .wb-chat-usage')`;
  fixture.claudeProfileId = 'id-pb1';
  await evaluate(`document.querySelector('#wbCanvas .wb-pane[data-terminal-id="${chatId}"] [data-chat-terminal]').click()`);
  await waitFor(`${chatLine}?.querySelectorAll('.wb-gauge').length === 3`, 'the chat gauge');
  const chatSelector = `#wbCanvas .wb-pane[data-terminal-id="${chatId}"] .wb-chat-usage`;
  const gaugeTexts = async () => (await texts(chatSelector)).map(text => text.replace(/\d+ ?(h|m|d|小时|分钟|天|시간|분|일)/gu, 'N$1'));
  await openConnections();
  await evaluate(`document.querySelector('[data-settings-section=general]').click()`);
  await chooseLanguage('en');
  const chatSwitched = await gaugeTexts();
  await closeSettings();
  assert(chatSwitched.length > 3);
  assert.doesNotMatch(chatSwitched.join(' '), /\p{Script=Hangul}/u, 'the gauge line, its title and aria-label follow at once');
  await evaluate(`document.querySelector('#wbCanvas .wb-pane[data-terminal-id="${chatId}"] [data-chat-terminal]').click()`);
  await evaluate("WhiteboxI18n.setLocale('ko')");
  await reload();
  console.log('PASS 연결 usage after an in-place language change: page, sign-in terminal name and chat gauge read like fresh ones');

  // Signed in: the window focus asks again at once, and reopening does too.
  await closeSettings();
  await openConnections();
  await pause(300);
  let asked = usageCalls();
  const signedIn = reloginProfiles();
  signedIn.providers.claude.profiles[2] = profile('pb4');
  setUsage(signedIn);
  await evaluate("window.dispatchEvent(new Event('focus'))");
  await waitFor(`!${pb4}`, 'the mark and button clear on focus');
  assert.equal(usageCalls(), asked + 1);
  assert.equal(await marked(), 'pb1:재로그인 필요');
  await closeSettings();
  setUsage(answer([profile(''), profile('pb4')]));
  asked = usageCalls();
  await openConnections();
  await waitFor('!document.querySelector("#wbUsage .wb-usage-expired")', 'and on reopening the page');
  await closeSettings();
  // Closed and opened again at once: the dialog's late "close" event must not
  // stop the reopened page.
  setUsage(reloginProfiles()); await reload(); await openConnections();
  await waitFor('document.querySelector("#wbUsage .wb-usage-expired")', 'a sign-in row again');
  await pause(300);
  await evaluate('document.querySelector("#wbSettings").close(); document.querySelector("[data-action=settings]").click(); document.querySelector("[data-settings-section=connections]").click()');
  await pause(800);
  setUsage(answer([profile(''), profile('pb4')]));
  await evaluate("window.dispatchEvent(new Event('focus'))");
  await waitFor('!document.querySelector("#wbUsage .wb-usage-expired")', 'reopened at once, the page still follows');
  asked = usageCalls();
  await closeSettings();
  await openConnections();
  await evaluate("window.dispatchEvent(new Event('focus'))");
  await pause(500);
  assert.equal(usageCalls(), asked, 'no faster poll once nothing needs a sign-in');
  await closeSettings();
  console.log('PASS 연결 sign-in button: only on login-required rows, one named terminal per press, disabled and focused while opening, failure stays with its reason, clears on focus and reopen');

  await new Promise(resolve => process.stdout.write('', resolve));
}

module.exports = run;
