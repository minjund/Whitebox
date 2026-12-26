'use strict';
// Settings › 연결: the 5-hour and weekly limits of every Claude profile on this
// computer and of Codex. It only shows them; nothing here chooses a profile.
(() => {
  const REASON_TEXT = {
    'token-expired': '한동안 안 써서 최신 값을 못 읽었어요',
    'credential-unreadable': '로그인은 돼 있는데 로그인 정보를 못 읽었어요',
    'request-failed': '사용량 서버에서 못 읽었어요. 잠시 뒤 다시 읽어요',
  };
  const t = text => window.WhiteboxWorkspaceI18n.t(text);
  const esc = value => window.WhiteboxRendererUtils.esc(value);
  // The saved login can no longer renew itself: only this state asks for a
  // sign-in. It is said once, in the risk color, on one line with the button that
  // opens its sign-in terminal; an idle profile's line stays quiet.
  const LOGIN_EXPIRED = '로그인 기한이 지났어요';
  const reasonText = reason => t(REASON_TEXT[reason]
    || (String(reason || '').startsWith('http-') ? REASON_TEXT['request-failed'] : '사용량을 읽지 못했어요'));
  let root = null, timer = 0, unsubscribe = null, signIn = null, opening = '';
  const failures = new Map(); // profile id -> why its sign-in terminal did not open
  const names = new Map();    // profile id -> its own name ('' for the default one)

  // Each AI has a panel of its own, with its mark and name on a strip at the top.
  function group(name, title) {
    return `<section class="wb-usage-group" data-usage="${name}" aria-labelledby="wbUsage-${name}">
      <h4 id="wbUsage-${name}"><span class="wb-usage-mark" aria-hidden="true">${window.WhiteboxProviderLogo(name)}</span>${title}</h4>
      <div class="wb-usage-head" aria-hidden="true" hidden><span></span><span></span><span></span></div>
      <ul class="wb-usage-list" aria-labelledby="wbUsage-${name}"></ul>
      <p class="wb-usage-empty" role="status" hidden></p>
      <p class="wb-usage-foot" hidden></p>
    </section>`;
  }

  function cells(limits) {
    return window.WhiteboxUsage.limitGauges(t, limits).map((gauge, index) => {
      const label = t(index ? '주간' : '5시간');
      return `<div class="wb-usage-cell">${window.WhiteboxUsage.gaugeHtml(esc, gauge
        ? { ...gauge, label, missing: t('값 없음') }
        : { kind: index ? 'weekly' : 'short', label, percent: null, title: t('값 없음'), missing: t('값 없음') })}</div>`;
    }).join('');
  }
  const nameCell = (name, detail) => `<strong title="${esc(name)}">${esc(name)}</strong>${detail ? `<span title="${esc(detail)}">${esc(detail)}</span>` : ''}`;
  const status = text => `<p class="wb-usage-status">${esc(text)}</p>`;
  const row = (key, name, body, { state = '', action = '', failure = '' } = {}) => ({ key, expired: Boolean(state), parts: [name, body, state, action, failure] });

  // A row is its name, its values or status, the sign-in line (state and button)
  // and why that failed: each is drawn on its own, so a refresh leaves the button
  // (and the keyboard focus on it) in place.
  function claudeRow(profile) {
    const name = profile.name || t('기본 프로필'), id = String(profile.id);
    const expired = profile.reason === 'login-required';
    names.set(id, profile.name || '');
    const age = profile.stale ? window.WhiteboxUsage.ageText(t, profile.updatedAt) : '';
    let body = '';
    if (!profile.available) {
      if (!expired) body = status(profile.loading ? t('읽는 중…') : reasonText(profile.reason));
    } else {
      // Saved values are shown while the first read still runs: that is not a failure.
      const note = profile.stale && !expired ? [age, profile.loading ? t('읽는 중…') : reasonText(profile.reason)].filter(Boolean).join(' · ') : '';
      body = cells(profile) + (note ? `<p class="wb-usage-note">${esc(note)}</p>` : '');
    }
    return row(id, nameCell(name, profile.folder), body, expired ? {
      state: `<p class="wb-usage-state" title="${esc(t(LOGIN_EXPIRED))}"><i aria-hidden="true"></i><span><b class="wb-usage-expired">${esc(t('재로그인 필요'))}</b>${age ? ` · ${esc(age)}` : ''}</span></p>`,
      action: `<button type="button" data-sign-in="${esc(id)}" aria-label="${esc(t('{name} 프로필 로그인').replace('{name}', () => name))}">${esc(t('로그인'))}</button>`,
      failure: failures.get(id) ? `<p role="alert">${esc(failures.get(id))}</p>` : '',
    } : {});
  }
  function codexRow(codex) {
    if (!codex?.available) {
      return row('codex', nameCell('Codex'), status(t(codex?.reason === 'usage-not-observed'
        ? '아직 기록된 사용량이 없어요. Codex를 한 번 쓰면 보여요' : '사용량을 읽지 못했어요')));
    }
    // Codex has no live read: the values are the ones its log last recorded.
    const recorded = Date.now() - Date.parse(codex.updatedAt) >= 5 * 60_000 ? window.WhiteboxUsage.ageText(t, codex.updatedAt) : '';
    return row('codex', nameCell('Codex', recorded), cells(codex));
  }

  // Only what changed is drawn again, so a refresh moves nothing else and keeps
  // the reader's scroll, selection and focus. Gone rows leave first: the rows
  // after them then need not move.
  const element = (tag, className, children = []) => {
    const node = Object.assign(document.createElement(tag), { className });
    node.append(...children);
    return node;
  };
  function newRow(key) {
    const [name, body, state, action, failure] = ['name', 'body', 'note-line', 'action', 'failure'].map(part => element('div', `wb-usage-${part}`));
    const line = element('div', 'wb-usage-line', [state, action]);
    const node = element('li', 'wb-usage-row', [name, body, line, failure]);
    node.dataset.key = key;
    node.usageParts = [name, body, state, action, failure];
    return node;
  }
  function patch(list, rows) {
    const keys = new Set(rows.map(item => item.key));
    for (const node of [...list.children]) if (!keys.has(node.dataset.key)) node.remove();
    const old = new Map([...list.children].map(node => [node.dataset.key, node]));
    rows.forEach((item, index) => {
      const node = old.get(item.key) || newRow(item.key);
      item.parts.forEach((html, part) => {
        const child = node.usageParts[part];
        if (child.usageHtml !== html) { child.innerHTML = html; child.usageHtml = html; }
        child.hidden = !html;
      });
      node.usageParts[2].parentElement.hidden = !item.expired;
      node.toggleAttribute('data-expired', item.expired);
      // Not the disabled attribute: that would drop the focus of the pressed button.
      const button = node.querySelector('[data-sign-in]');
      button?.setAttribute('aria-disabled', String(Boolean(opening)));
      button?.toggleAttribute('data-opening', opening === button.dataset.signIn);
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null);
    });
  }
  function fill(name, rows, empty = '', foot = '') {
    const section = root.querySelector(`[data-usage="${name}"]`);
    patch(section.querySelector('.wb-usage-list'), rows);
    const head = section.querySelector('.wb-usage-head');
    head.hidden = !section.querySelector('.wb-usage-cell');
    // The language can change while the page is kept: the heads are words too.
    head.children[1].textContent = t('5시간 한도');
    head.children[2].textContent = t('주간 한도');
    for (const [selector, text] of [['.wb-usage-empty', empty], ['.wb-usage-foot', foot]]) {
      const line = section.querySelector(selector);
      if (line.textContent !== text) line.textContent = text;
      line.hidden = !text;
    }
  }

  function render() {
    if (!root) return;
    const data = window.WhiteboxUsage.data();
    if (!data) {
      const text = t(window.WhiteboxUsage.failed() ? '사용량을 읽지 못했어요. 잠시 뒤 다시 읽어요' : '사용량을 불러오는 중…');
      fill('claude', [], text); fill('codex', [], text); return;
    }
    const claude = data.providers?.claude, profiles = Array.isArray(claude?.profiles) ? claude.profiles : null;
    const empty = profiles?.length ? ''
      : t(!profiles ? '사용량을 읽지 못했어요' : claude.profilesLoading ? '사용량을 불러오는 중…' : 'Claude 프로필을 찾지 못했어요');
    const idle = profiles?.some(item => item.reason === 'token-expired' && !item.loading);
    fill('claude', (profiles || []).map(claudeRow), empty,
      idle ? t('한동안 안 쓴 프로필은 최신 값을 못 읽어요. Claude를 그 프로필로 한 번 쓰면 다시 보여요.') : '');
    fill('codex', [codexRow(data.providers?.codex)]);
  }

  async function press(id) {
    if (opening) return; // One terminal per press, however often it is clicked.
    opening = id; failures.delete(id); render();
    try { await signIn(id, names.get(id)); }
    catch (error) { failures.set(id, String(error?.message || error)); }
    finally { opening = ''; render(); }
  }

  // Back after signing a profile in (the page opened, or the window focused):
  // its mark should not wait out the minute.
  function recheck() {
    const expired = window.WhiteboxUsage.data()?.providers?.claude?.profiles?.some(item => item.reason === 'login-required');
    window.WhiteboxUsage.refresh(window.whitebox, { now: Boolean(expired) });
  }

  // Open while the 연결 page is shown: the shared read keeps its own pace (and
  // waits while the window is hidden); the tick also moves reset times and ages.
  function open(element, actions = {}) {
    if (!element) return;
    root = element; signIn = actions.signIn;
    if (!root.firstElementChild) {
      root.innerHTML = group('claude', 'Claude') + group('codex', 'Codex');
      root.addEventListener('click', event => { const button = event.target.closest('[data-sign-in]'); if (button) press(button.dataset.signIn); });
    }
    unsubscribe ||= window.WhiteboxUsage.subscribe(render);
    timer ||= setInterval(() => { window.WhiteboxUsage.refresh(); render(); }, 1000);
    render();
    window.addEventListener('focus', recheck);
    recheck();
  }
  function close() {
    clearInterval(timer); timer = 0;
    failures.clear();
    window.removeEventListener('focus', recheck);
    unsubscribe?.(); unsubscribe = null;
  }

  // Changed on another settings page: the kept page is not left in the old language.
  window.addEventListener('whitebox:locale-changed', render);

  window.WhiteboxUsageSettings = Object.freeze({ open, close });
})();
