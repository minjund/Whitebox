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
  // sign-in. It is marked beside the name, unlike an idle profile's quiet line.
  const LOGIN_AGAIN = '이 프로필로 Claude를 열고 /login을 실행해 주세요';
  const reasonText = reason => t(REASON_TEXT[reason]
    || (String(reason || '').startsWith('http-') ? REASON_TEXT['request-failed'] : '사용량을 읽지 못했어요'));
  let root = null, timer = 0, unsubscribe = null;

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
  const nameCell = (name, detail, mark = '') => `<div class="wb-usage-name"><div class="wb-usage-title"><strong title="${esc(name)}">${esc(name)}</strong>${mark ? `<em class="wb-usage-mark">${esc(mark)}</em>` : ''}</div>${detail ? `<span title="${esc(detail)}">${esc(detail)}</span>` : ''}</div>`;
  const status = text => `<p class="wb-usage-status">${esc(text)}</p>`;

  function claudeRow(profile) {
    const name = profile.name || t('기본 프로필');
    const signIn = profile.reason === 'login-required';
    const why = () => (signIn ? t(LOGIN_AGAIN) : reasonText(profile.reason));
    let body;
    if (!profile.available) body = status(signIn ? why() : profile.loading ? t('읽는 중…') : why());
    else {
      // Saved values are shown while the first read still runs: that is not a failure.
      const note = profile.stale ? [window.WhiteboxUsage.ageText(t, profile.updatedAt), profile.loading && !signIn ? t('읽는 중…') : why()].filter(Boolean).join(' · ') : '';
      body = cells(profile) + (note ? `<p class="wb-usage-note">${esc(note)}</p>` : '');
    }
    return { key: String(profile.id), html: nameCell(name, profile.folder, signIn ? t('재로그인 필요') : '') + body };
  }
  function codexRow(codex) {
    if (!codex?.available) {
      return { key: 'codex', html: nameCell('Codex') + status(t(codex?.reason === 'usage-not-observed'
        ? '아직 기록된 사용량이 없어요. Codex를 한 번 쓰면 보여요' : '사용량을 읽지 못했어요')) };
    }
    // Codex has no live read: the values are the ones its log last recorded.
    const recorded = Date.now() - Date.parse(codex.updatedAt) >= 5 * 60_000 ? window.WhiteboxUsage.ageText(t, codex.updatedAt) : '';
    return { key: 'codex', html: nameCell('Codex', recorded) + cells(codex) };
  }

  // Only the rows that changed are drawn again, so a refresh moves nothing else
  // and keeps the reader's scroll and selection.
  function patch(list, rows) {
    const old = new Map([...list.children].map(node => [node.dataset.key, node]));
    rows.forEach((row, index) => {
      let node = old.get(row.key);
      if (!node) { node = document.createElement('li'); node.className = 'wb-usage-row'; node.dataset.key = row.key; }
      old.delete(row.key);
      if (node.usageHtml !== row.html) { node.innerHTML = row.html; node.usageHtml = row.html; }
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null);
    });
    for (const node of old.values()) node.remove();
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

  // Open while the 연결 page is shown: the shared read keeps its own pace (and
  // waits while the window is hidden); the tick also moves reset times and ages.
  function open(element) {
    if (!element) return;
    root = element;
    if (!root.firstElementChild) root.innerHTML = group('claude', 'Claude') + group('codex', 'Codex');
    unsubscribe ||= window.WhiteboxUsage.subscribe(render);
    timer ||= setInterval(() => { window.WhiteboxUsage.refresh(); render(); }, 1000);
    render();
    window.WhiteboxUsage.refresh();
  }
  function close() {
    clearInterval(timer); timer = 0;
    unsubscribe?.(); unsubscribe = null;
  }

  window.WhiteboxUsageSettings = Object.freeze({ open, close });
})();
