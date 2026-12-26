'use strict';
// Account usage limits, shared by the chat gauge (terminal-chat.js) and
// Settings › 연결 (settings-usage.js): one read of api.providerUsage() for both,
// the gauge itself and the words for reset times and old values.
(() => {
  // The main process keeps its own cache; this is only how often it is asked.
  // A profile still being read is asked for again soon.
  const REFRESH_MS = 60_000, LOADING_MS = 2_000;
  const listeners = new Set();
  let data = null, readAt = 0, pending = false, failed = false;
  // The hidden Claude profiles as last heard of, and how often that changed.
  let hidden = new Set(), changes = 0;
  const notify = () => { for (const listener of listeners) listener(); };
  function withHidden(answer) {
    const profiles = answer?.providers?.claude?.profiles;
    if (!Array.isArray(profiles)) return answer;
    return { ...answer, providers: { ...answer.providers, claude: { ...answer.providers.claude,
      profiles: profiles.map(profile => ({ ...profile, hidden: hidden.has(profile.id) })) } } };
  }
  function applyHidden(choice) {
    if (!Array.isArray(choice?.hidden)) return;
    hidden = new Set(choice.hidden); changes += 1;
    data = withHidden(data);
    notify();
  }
  // Hides or shows a Claude profile. Nothing changes here unless it was saved.
  const setProfileHidden = async (api, id, value) => applyHidden(await api.setClaudeProfileHidden(id, value));

  // `now` asks without waiting out the minute (a page opened after a sign-in).
  function refresh(api = window.whitebox, { now = false } = {}) {
    if (pending || document.hidden || typeof api?.providerUsage !== 'function') return;
    if (!now && Date.now() - readAt < (data?.providers?.claude?.profilesLoading ? LOADING_MS : REFRESH_MS)) return;
    pending = true;
    const asked = changes;
    // An answer asked for before a profile was hidden or shown does not undo that.
    Promise.resolve(api.providerUsage()).then(result => { failed = !result; if (result) data = asked === changes ? result : withHidden(result); }, () => { failed = true; })
      .finally(() => { pending = false; readAt = Date.now(); notify(); });
  }
  const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };

  // The limits of the Claude profile a terminal runs on. An unknown profile has
  // none: another account's numbers are never shown in its place.
  const claudeProfile = id => (id && data?.providers?.claude?.profiles?.find(item => item.id === id)) || null;

  function resetText(t, at) {
    const left = Date.parse(at) - Date.now();
    if (!Number.isFinite(left) || left <= 0) return '';
    const minutes = Math.ceil(left / 60000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
    if (days >= 1) return t('{days}일 뒤 초기화').replace('{days}', String(days));
    if (hours >= 1) return t('{hours}시간 {minutes}분 뒤 초기화').replace('{hours}', String(hours)).replace('{minutes}', String(minutes % 60));
    return t('{minutes}분 뒤 초기화').replace('{minutes}', String(minutes));
  }
  function ageText(t, updatedAt) {
    const then = Date.parse(updatedAt);
    if (!Number.isFinite(then)) return '';
    const minutes = Math.max(1, Math.round((Date.now() - then) / 60000)), hours = Math.floor(minutes / 60);
    if (hours >= 24) return t('{days}일 전 값').replace('{days}', String(Math.floor(hours / 24)));
    if (hours >= 1) return t('{hours}시간 전 값').replace('{hours}', String(hours));
    return t('{minutes}분 전 값').replace('{minutes}', String(minutes));
  }

  const known = value => Boolean(value) && value.usedPercent !== null && value.usedPercent !== '' && Number.isFinite(Number(value.usedPercent));
  // A window whose reset time has passed starts over. That is only known for a
  // fresh value: after an old one the use since the reset is unknown.
  function shown(value, stale) {
    if (!known(value)) return null;
    const passed = Boolean(value.resetsAt) && Date.parse(value.resetsAt) <= Date.now();
    if (passed) return { percent: stale ? null : 0, passed };
    return { percent: Math.max(0, Math.min(100, Math.round(Number(value.usedPercent)))), passed };
  }
  function limitText(t, label, value, stale = false) {
    const state = shown(value, stale);
    if (!state) return '';
    const reset = state.passed ? '' : resetText(t, value.resetsAt);
    return `${t(label)} ${state.percent === null ? '–' : `${state.percent}%`}${reset ? ` (${reset})` : ''}`;
  }
  // The 5-hour and weekly gauges of one account. A missing value has no gauge
  // here (null), so each place says so in its own way instead of showing 0%.
  function limitGauges(t, limits) {
    const stale = Boolean(limits?.stale);
    const note = stale && ageText(t, limits.updatedAt) ? ` · ${ageText(t, limits.updatedAt)}` : '';
    return [['5시간', limits?.shortWindow, 'short'], ['주간', limits?.weekly, 'weekly']].map(([label, value, kind]) => {
      const state = shown(value, stale);
      if (!state) return null;
      return { kind, label: t(label), percent: state.percent, stale, title: limitText(t, label, value, stale) + note,
        reset: state.passed ? '' : resetText(t, value.resetsAt) };
    });
  }

  // One gauge per measure: its share used, amber from 70%, red from 90%.
  function gaugeHtml(esc, gauge) {
    const level = gauge.percent === null ? 'none' : gauge.percent >= 90 ? 'high' : gauge.percent >= 70 ? 'warn' : 'ok';
    const value = gauge.percent === null ? (gauge.missing ? `<span aria-hidden="true">–</span><span class="wb-visually-hidden">${esc(gauge.missing)}</span>` : '–') : `${gauge.percent}%`;
    return `<span class="wb-gauge" data-level="${level}"${gauge.stale ? ' data-stale="true"' : ''} title="${esc(gauge.title)}"><span class="wb-gauge-label">${esc(gauge.label)}</span><span class="wb-gauge-bar" aria-hidden="true"><i style="width:${gauge.percent || 0}%"></i></span><b>${value}</b>${gauge.reset ? `<span class="wb-gauge-reset" data-reset="${gauge.kind}">${esc(gauge.reset)}</span>` : ''}</span>`;
  }

  window.whitebox?.onClaudeProfileVisibility?.(applyHidden);

  window.WhiteboxUsage = Object.freeze({
    refresh, subscribe, setProfileHidden, claudeProfile, resetText, ageText, limitText, limitGauges, gaugeHtml,
    data: () => data, failed: () => failed,
  });
})();
