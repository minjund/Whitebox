'use strict';
// Another Claude account for a chat already running (src/claudeAccountSwitch.js):
// its button in the message box's row, the page that says what the change means,
// and what the pane says while and after it. Used by terminal-chat.js, whose
// waiting messages (`queue`) stay here until the other Claude is ready.
window.WhiteboxChatAccountSwitch = function createChatAccountSwitch({ api, t, esc, accounts, session, member, target, off, queue, render, redraw, signIn }) {
  const PLAN_MS = 10_000, ACTIVE = ['leaving', 'launching', 'preparing', 'needs-user'];
  const own = new Map();     // id -> { account, name, switchId, oldPid } from the press until main's list has the change
  const plans = new Map();   // id -> { key, at, result } of the page that is open
  const refused = new Map(); // id -> says why the last wish came to nothing, in the language of now
  const refusal = id => { const say = refused.get(id); return typeof say === 'function' ? say() : ''; };
  const seen = new Map();    // id -> the change this window saw under way
  const asked = new Set();   // the panes whose first account the person opened again
  const names = new Map();   // account id -> its name when last listed

  const change = id => { const s = session(id), found = member(id)?.accountSwitch; return found && member(id).creationId === s?.creationId ? found : null; };
  const active = id => { const found = change(id); return found && ACTIVE.includes(found.state) ? found : null; };
  const switching = id => own.has(id) || Boolean(active(id));
  // Neither account's Claude runs: the chat stays with the way back, not a bare shell.
  const stranded = id => { const found = change(id); return found?.state === 'failed' && found.reopen && !(member(id).providerPid > 0) ? found : null; };
  const nameOf = (id, known = '') => { const name = accounts.nameOf(id); if (name) names.set(id, name); return name || names.get(id) || known || t('기본 프로필'); };
  const current = id => active(id)?.from.account || member(id)?.activity?.claudeProfileId || '';

  // Why it cannot be changed now, in the words of the person's next step.
  function blocked(id) {
    if (switching(id)) return t('계정을 바꾸는 중이에요');
    if (!['shell', 'powershell'].includes(session(id)?.type)) return t('이 종류의 터미널에서는 실행 중인 대화의 계정을 바꿀 수 없어요');
    return off(id) || (Number(member(id)?.activity?.background?.count) > 0 ? t('백그라운드 작업이 끝나면 바꿀 수 있어요') : '');
  }
  function draw(id, row) {
    const using = current(id), going = own.get(id)?.account || active(id)?.to.account, away = active(id)?.leg === 'back';
    // Something to choose, or a change under way.
    const shown = member(id)?.provider === 'claude' && Boolean(using) && accounts.offered().some(item => item.id !== using) || switching(id);
    if (using) nameOf(using);
    const name = shown ? nameOf(going && !away ? going : using || active(id)?.from.account, active(id)?.to.name || own.get(id)?.name) : '';
    row.draw('account', { shown, text: name, title: t('Claude 계정 바꾸기 · 지금 {name}').replace('{name}', name), off: shown ? blocked(id) : '', waiting: switching(id) });
  }

  // --- The menu: the accounts, then a page for the one picked --------------------
  const FAILED = {
    BUSY: '지금은 AI가 바빠서 바꾸지 않았어요. 잠시 뒤 다시 골라 주세요.', QUESTION: '터미널의 질문에 먼저 답해 주세요', DRAFT: '터미널 입력창에 쓰던 글이 있어서 바꾸지 않았어요. 그 글을 보내거나 지운 뒤 다시 골라 주세요.',
    SCREEN: '터미널 화면을 읽지 못해서 바꾸지 않았어요. 잠시 뒤 다시 골라 주세요.', SESSION_CHANGED: 'AI가 다시 시작돼서 바꾸지 않았어요. 다시 골라 주세요.', UNSUPPORTED: '이 AI에서는 여기서 바꿀 수 없어요.',
    BACKGROUND: '이 대화가 시작한 백그라운드 작업이 아직 돌고 있어요. 끝난 뒤 바꿔 주세요.', SWITCHING: '계정을 바꾸는 중이에요',
    ACCOUNT_NOT_FOUND: '고른 Claude 계정의 폴더를 찾을 수 없어요. 다른 계정을 골라 주세요.', ACCOUNT_LOGIN: '고른 Claude 계정은 다시 로그인해야 해요. 계정 목록에서 누르면 로그인 터미널이 열려요.',
    SAME_ACCOUNT: '이미 이 계정을 쓰고 있어요.', ACCOUNT_UNKNOWN: '이 대화가 지금 쓰는 계정을 확인하지 못했어요. 잠시 뒤 다시 골라 주세요.', TERMINAL_UNSUPPORTED: '이 종류의 터미널에서는 실행 중인 대화의 계정을 바꿀 수 없어요',
    TRANSCRIPT: '이 대화의 기록을 찾거나 읽지 못해서 바꾸지 않았어요. 지금 계정은 그대로예요.',
    FOLDER_LEFT: '이 대화는 처음 연 폴더를 떠나 다른 폴더(워크트리나 /cd)에서 일하고 있어서 계정을 바꿀 수 없어요.',
    TRIAL: '그 계정에서 이 대화를 열어 보지 못했어요. 지금 계정은 그대로예요.', EXIT: '지금 켜져 있는 Claude가 끝나지 않아서 바꾸지 않았어요.', MENU_OPEN: '터미널에 설정 메뉴가 열려 있어요. 터미널에서 닫아 주세요.',
    LAUNCH_FAILED: '그 계정에서 Claude가 켜지지 않았어요.', AI_EXITED: '그 계정의 Claude가 준비하다가 꺼졌어요.', READY_TIMEOUT: '그 계정의 Claude가 너무 오래 준비되지 않았어요.', WRONG_ACCOUNT: 'Claude가 고른 계정이 아닌 다른 계정으로 켜졌어요.',
    DECLINED: '계정을 바꾸지 않기로 골랐어요.', TERMINAL_CLOSED: '터미널이 닫혔어요.', APP_RESTARTED: '바꾸는 중에 앱이 다시 시작됐어요.',
  };
  const why = code => t(FAILED[code] || '바꾸지 못했어요. 다시 골라 주세요.');
  const LOST = { model: '모델 {name} (그 계정의 기본 모델로 시작해요)', effort: '추론 강도 {name}', fast: 'Fast (요금이 따로 들어서 꺼진 채로 시작해요)', bypass: '권한 확인 건너뛰기 (다시 물어봐요)', flag: '실행 옵션 {name}' };
  const lost = ({ kind, name }) => t(LOST[kind] || '{name}').replace('{name}', name);

  function plan(id, account) {
    const key = `${member(id)?.providerPid}:${account}`, known = plans.get(id);
    if (known?.key === key && (!known.result || Date.now() - known.at < PLAN_MS)) return known.result;
    const mine = { key, at: 0, result: null };
    plans.set(id, mine);
    Promise.resolve(api.terminalCollaboration({ operation: 'chat-account-plan', ...target(id), account })).catch(error => { console.warn('chat-account-plan:', error); return null; }).then(result => {
      if (plans.get(id) !== mine) return;
      Object.assign(mine, { at: Date.now(), result: result || { ok: false, code: 'FAILED' } });
      redraw(id);
    });
    return null;
  }
  function menu(id, page) {
    const using = current(id), label = t('Claude 계정');
    if (!page) {
      plans.delete(id);
      const rows = accounts.rows(), away = accounts.find(using);
      // Hidden in Settings, and still the one this chat runs on.
      if (!rows.some(row => row.id === using)) rows.unshift({ id: using, name: nameOf(using), note: away?.folder || '' });
      return { label, value: using, note: t('고르면 바꾸기 전에 달라지는 점을 먼저 보여 드려요.'), pick: next => pick(id, next),
        rows: rows.map(row => row.id === using || accounts.signedOut(accounts.find(row.id)) ? row : { ...row, page: row.id }) };
    }
    const name = nameOf(page), result = plan(id, page), back = { id: 'back', name: t('계정 목록'), page: '', back: true };
    if (!result) return { label, value: null, rows: [back], note: t('이어질 수 있는지 확인하는 중…'), pick() {} };
    if (!result.ok) return { label, value: null, rows: [back], note: why(result.code), pick() {} };
    const words = [result.fresh ? t('{name} 계정의 사용량을 써요.') : t('지금까지의 대화 전체가 {name} 계정으로 전달되고, 그 계정의 사용량을 써요.'), t('이 터미널의 Claude를 끝내고 그 계정으로 다시 켜요.'),
      ...(result.dropped?.length ? [t('이어지지 않는 것: {list}').replace('{list}', result.dropped.map(lost).join(', '))] : [])];
    return { label, value: null, pick: () => start(id, page), rows: [back, { id: 'go', name: t('{name} 계정으로 이어 가기').replace('{name}', name), note: words.join('\n').replaceAll('{name}', name), action: true }] };
  }
  function pick(id, account) {
    const item = accounts.find(account);
    if (!accounts.signedOut(item)) return;
    // A pulled-out window has no place for another terminal.
    if (!signIn) { refused.set(id, () => t('이 계정은 본 창의 설정 › 연결에서 다시 로그인해 주세요.')); render(id); return; }
    Promise.resolve(signIn(account, item.name || '')).catch(error => { refused.set(id, () => String(error.message || error)); render(id); });
  }

  // --- The change ---------------------------------------------------------------
  async function start(id, account) {
    if (blocked(id)) return;
    const mine = { account, name: nameOf(account), switchId: crypto.randomUUID(), oldPid: member(id).providerPid };
    own.set(id, mine); refused.delete(id); render(id);
    let result;
    try { result = await api.terminalCollaboration({ operation: 'chat-account-switch', id: mine.switchId, account, ...target(id) }); }
    catch (error) { console.warn('chat-account-switch:', error); }
    if (own.get(id) !== mine) return;
    // Main's next list says how it goes on; until then its answer does.
    if (result?.ok) { mine.answered = true; settle(id); return; }
    own.delete(id); refused.set(id, () => why(result?.code)); keep(id); render(id);
  }
  async function reopen(id) {
    const found = change(id);
    if (!found || own.has(id)) return;
    const mine = { account: found.from.account, name: found.from.name, switchId: found.id, oldPid: 0 };
    own.set(id, mine); refused.delete(id); render(id);
    const result = await Promise.resolve(api.terminalCollaboration({ operation: 'chat-account-reopen', switchId: found.id, targetId: id })).catch(error => { console.warn('chat-account-reopen:', error); return null; });
    if (own.get(id) !== mine) return;
    if (result?.ok) { mine.answered = true; asked.add(id); return; }
    own.delete(id); refused.set(id, () => why(result?.code)); render(id);
  }
  // The person's way out of a wait. What comes of it is in main's next list.
  async function giveUp(id) {
    const found = active(id);
    if (!found) return;
    const result = await Promise.resolve(api.terminalCollaboration({ operation: 'chat-account-back', switchId: found.id, targetId: id })).catch(error => { console.warn('chat-account-back:', error); return null; });
    if (!result?.ok && active(id)) { refused.set(id, () => t('계정을 되돌리지 못했어요. 잠시 뒤 다시 눌러 주세요.')); render(id); }
  }
  // Messages written meanwhile counted on the change: without it the person sends them (`anyway`: they did).
  function keep(id) { for (const item of queue(id)) if (item.moving && !item.anyway && item.state === 'queued') Object.assign(item, { state: 'held', change: { name: 'account', failed: true } }); }
  // After every list from main.
  function settle(id) {
    const mine = own.get(id), found = change(id);
    if (mine?.answered && found?.id === mine.switchId) { own.delete(id); seen.set(id, found.id); }
    if (active(id)) { seen.set(id, found.id); return; }
    if (own.has(id)) return;
    if (found && seen.get(id) === found.id) {
      seen.delete(id);
      // Back on the first account because the person said so: nothing failed, and what they wrote goes there.
      const wanted = asked.delete(id) && found.state === 'returned';
      if (!wanted && !['done', 'undone'].includes(found.state)) keep(id);
      if (!wanted && found.state === 'returned') refused.set(id, () => `${why(found.code)} ${t('{name} 계정으로 계속해요.').replace('{name}', nameOf(found.from.account, found.from.name))}`);
      render(id);
    }
    // The Claude that answers here now takes what waited, each message once.
    const m = member(id);
    if (m?.provider === 'claude' && m.providerPid > 0) for (const item of queue(id)) if (item.moving && ['queued', 'held'].includes(item.state)) { Object.assign(item, { targetProviderPid: m.providerPid, targetProvider: 'claude' }); delete item.moving; }
  }

  // --- What the pane says --------------------------------------------------------
  const WAITING = { account: 'Claude가 이 대화를 다른 계정에서 이어도 되는지 묻고 있어요. 답하면 이어서 바꿔요.', login: 'Claude에 로그인해야 해요. 답하면 이어서 바꿔요.', trust: 'Claude가 이 폴더를 믿어도 되는지 묻고 있어요. 답하면 이어서 바꿔요.',
    unknown: 'Claude의 화면을 알아보지 못했어요. 터미널을 확인해 주세요. 준비되면 이어서 바꿔요.' };
  function html(id) {
    const now = active(id), going = own.get(id);
    const put = (text, buttons = '', kind = '') => `<div class="wb-chat-account-state${kind}" role="status"><span>${esc(text)}</span>${buttons}</div>`;
    const terminal = `<button type="button" data-chat-account="terminal">${esc(t('터미널에서 보기'))}</button>`;
    if (now?.state === 'needs-user') return put(t(WAITING[now.blocked?.kind] || 'Claude가 시작하기 전에 묻고 있어요. 답하면 이어서 바꿔요.') + (refused.has(id) ? ` ${refusal(id)}` : ''),
      `${terminal}<button type="button" data-chat-account="back">${esc(now.leg === 'back' ? t('그만 기다리기') : t('{name} 계정으로 돌아가기').replace('{name}', nameOf(now.from.account, now.from.name)))}</button>`);
    if (now?.leg === 'back') return put(t('{name} 계정으로 돌아가는 중…').replace('{name}', nameOf(now.from.account, now.from.name)));
    if (now || going) return put(t('{name} 계정으로 바꾸는 중… 쓰는 글은 준비되면 보낼게요.').replace('{name}', nameOf(now?.to.account || going.account, now?.to.name || going?.name)));
    const left = stranded(id), text = refusal(id);
    if (left) return put(`${text || why(left.code)} ${t('지금은 이 터미널에 Claude가 켜져 있지 않아요.')}`, `<button type="button" data-chat-account="reopen">${esc(t('{name} 계정으로 다시 열기').replace('{name}', nameOf(left.from.account, left.from.name)))}</button>${terminal}`, ' is-problem');
    return text ? put(text, `<button type="button" data-chat-account="close">${esc(t('닫기'))}</button>`, ' is-problem') : '';
  }
  function press(id, action, showTerminal) {
    if (action === 'reopen') reopen(id);
    else if (action === 'back') giveUp(id);
    else if (action === 'terminal') showTerminal();
    else { refused.delete(id); render(id); }
  }
  return {
    draw, menu, switching, settle, html, press,
    keeps: id => switching(id) || Boolean(stranded(id)),
    // A message sent now goes to the Claude that comes.
    marks: id => switching(id) || Boolean(stranded(id)) ? { moving: true } : {},
    sent: id => refused.delete(id),
    forget(id) { for (const map of [own, plans, refused, seen, asked]) map.delete(id); },
  };
};
