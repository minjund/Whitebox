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
  // sign-in. It is marked beside the name, unlike an idle profile's quiet line,
  // and has the button that opens its sign-in terminal.
  const LOGIN_EXPIRED = '로그인 기한이 지났어요';
  const reasonText = reason => t(REASON_TEXT[reason]
    || (String(reason || '').startsWith('http-') ? REASON_TEXT['request-failed'] : '사용량을 읽지 못했어요'));
  let root = null, timer = 0, unsubscribe = null, signIn = null, opening = '';
  const failures = new Map(); // profile id -> why its sign-in terminal did not open
  const names = new Map();    // profile id -> the name shown in its row

  function group(name, title) {
    return `<section class="wb-usage-group" data-usage="${name}" aria-labelledby="wbUsage-${name}">
      <h4 id="wbUsage-${name}">${title}</h4>
      <div class="wb-usage-head" aria-hidden="true" hidden><span></span><span>${esc(t('5시간 한도'))}</span><span>${esc(t('주간 한도'))}</span></div>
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
  const nameCell = (name, detail, mark = '') => `<div class="wb-usage-title"><strong title="${esc(name)}">${esc(name)}</strong>${mark ? `<em class="wb-usage-mark">${esc(mark)}</em>` : ''}</div>${detail ? `<span title="${esc(detail)}">${esc(detail)}</span>` : ''}`;
  const status = text => `<p class="wb-usage-status">${esc(text)}</p>`;

  // A row is its name, its values or status, the sign-in button and why that
  // failed: each is drawn on its own, so a refresh leaves the button (and the
  // keyboard focus on it) in place.
  function claudeRow(profile) {
    const name = profile.name || t('기본 프로필'), id = String(profile.id);
    const expired = profile.reason === 'login-required';
    names.set(id, name);
    const why = () => (expired ? t(LOGIN_EXPIRED) : reasonText(profile.reason));
    let body;
    if (!profile.available) body = status(!expired && profile.loading ? t('읽는 중…') : why());
    else {
      // Saved values are shown while the first read still runs: that is not a failure.
      const note = profile.stale ? [window.WhiteboxUsage.ageText(t, profile.updatedAt), profile.loading && !expired ? t('읽는 중…') : why()].filter(Boolean).join(' · ') : '';
      body = cells(profile) + (note ? `<p class="wb-usage-note">${esc(note)}</p>` : '');
    }
    const button = expired ? `<button type="button" data-sign-in="${esc(id)}" aria-label="${esc(t('{name} 프로필 로그인').replace('{name}', () => name))}">${esc(t('로그인'))}</button>` : '';
    const failure = expired && failures.get(id) ? `<p role="alert">${esc(failures.get(id))}</p>` : '';
    return { key: id, parts: [nameCell(name, profile.folder, expired ? t('재로그인 필요') : ''), body, button, failure] };
  }
  function codexRow(codex) {
    if (!codex?.available) {
      return { key: 'codex', parts: [nameCell('Codex'), status(t(codex?.reason === 'usage-not-observed'
        ? '아직 기록된 사용량이 없어요. Codex를 한 번 쓰면 보여요' : '사용량을 읽지 못했어요')), '', ''] };
    }
    // Codex has no live read: the values are the ones its log last recorded.
    const recorded = Date.now() - Date.parse(codex.updatedAt) >= 5 * 60_000 ? window.WhiteboxUsage.ageText(t, codex.updatedAt) : '';
    return { key: 'codex', parts: [nameCell('Codex', recorded), cells(codex), '', ''] };
  }

  // Only what changed is drawn again, so a refresh moves nothing else and keeps
  // the reader's scroll, selection and focus. Gone rows leave first: the rows
  // after them then need not move.
  const PARTS = ['wb-usage-name', 'wb-usage-body', 'wb-usage-action', 'wb-usage-failure'];
  function patch(list, rows) {
    const keys = new Set(rows.map(row => row.key));
    for (const node of [...list.children]) if (!keys.has(node.dataset.key)) node.remove();
    const old = new Map([...list.children].map(node => [node.dataset.key, node]));
    rows.forEach((row, index) => {
      let node = old.get(row.key);
      if (!node) {
        node = document.createElement('li'); node.className = 'wb-usage-row'; node.dataset.key = row.key;
        node.append(...PARTS.map(name => Object.assign(document.createElement('div'), { className: name })));
      }
      row.parts.forEach((html, part) => {
        const child = node.children[part];
        if (child.usageHtml !== html) { child.innerHTML = html; child.usageHtml = html; }
        child.hidden = !html;
      });
      // Not the disabled attribute: that would drop the focus of the pressed button.
      node.querySelector('[data-sign-in]')?.setAttribute('aria-disabled', String(Boolean(opening)));
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null);
    });
  }
  function fill(name, rows, empty = '', foot = '') {
    const section = root.querySelector(`[data-usage="${name}"]`);
    patch(section.querySelector('.wb-usage-list'), rows);
    section.querySelector('.wb-usage-head').hidden = !section.querySelector('.wb-usage-cell');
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

  window.WhiteboxUsageSettings = Object.freeze({ open, close });
})();
