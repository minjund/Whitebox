'use strict';

(() => {
  const api = window.trayPopover;
  const root = document.documentElement;
  const card = document.getElementById('card');
  const byId = id => document.getElementById(id);
  const confirmCard = byId('confirm');
  const quitButton = byId('quit');
  const motion = window.WhiteboxMotion;
  // Each opening is another picture: what changed while it was closed is not
  // played. Within one opening, rows that arrive or change place are.
  let opening = 0;
  let painted = false;
  let introduced = -1;

  const PROVIDER_BADGE = { claude: 'C', codex: 'X' };

  function setText(id, value) {
    const node = byId(id);
    if (node) node.textContent = value == null ? '' : String(value);
  }

  function relativeTime(value, locale) {
    const time = Date.parse(value || '');
    if (!Number.isFinite(time)) return '';
    const seconds = Math.round((time - Date.now()) / 1000);
    const abs = Math.abs(seconds);
    try {
      const format = new Intl.RelativeTimeFormat(locale || 'ko', { numeric: 'auto' });
      if (abs < 45) return format.format(0, 'second');
      if (abs < 3600) return format.format(Math.round(seconds / 60), 'minute');
      if (abs < 86400) return format.format(Math.round(seconds / 3600), 'hour');
      return format.format(Math.round(seconds / 86400), 'day');
    } catch {
      return '';
    }
  }

  // A count or summary that really changed while the popover is being looked at.
  function setLive(id, value) {
    const node = byId(id), before = node?.textContent;
    setText(id, value);
    if (painted) motion?.value?.(node, before);
  }

  // The person opened it: its parts arrive one after the other, once for each
  // opening. A new window may not count as shown yet when it is first drawn.
  function introduce() {
    if (introduced === opening) return;
    if (document.hidden) { document.addEventListener('visibilitychange', introduce, { once: true }); return; }
    introduced = opening;
    motion?.stagger?.(card.querySelectorAll('.head, .stat, .section-label, #list > *, .actions'), { from: 'below' });
  }

  function rowFor(item, copy, locale) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row';
    row.dataset.id = String(item.id || '');
    const provider = String(item.provider || '').toLowerCase();
    const badge = document.createElement('span');
    badge.className = `prov ${PROVIDER_BADGE[provider] ? provider : ''}`.trim();
    badge.textContent = PROVIDER_BADGE[provider] || '>_';
    badge.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'row-text';
    const title = document.createElement('span');
    title.className = 'row-title';
    title.textContent = item.title || '';
    const meta = document.createElement('span');
    meta.className = 'row-meta';
    meta.textContent = [item.meta, relativeTime(item.updatedAt, locale)].filter(Boolean).join(' · ');
    text.append(title, meta);

    const tag = document.createElement('span');
    tag.className = item.kind === 'run' ? 'tag run' : 'tag';
    tag.textContent = item.kind === 'run' ? copy.tagRun : copy.tagTerminal;

    row.append(badge, text, tag);
    row.addEventListener('click', () => { void api.openMain(); });
    return row;
  }

  function render(next) {
    if (!next || typeof next !== 'object') return;
    const copy = next.copy || {};
    root.lang = next.locale || 'ko';
    root.dataset.theme = next.theme === 'light' ? 'light' : 'dark';

    setLive('summary', copy.summary);
    setText('terminalsLabel', copy.terminalsLabel);
    setLive('terminalsCount', next.terminals || 0);
    setText('terminalsUnit', copy.unit);
    setText('terminalsNote', copy.terminalsNote);
    setText('runsLabel', copy.runsLabel);
    setLive('runsCount', next.runs || 0);
    setText('runsUnit', copy.unit);
    setText('runsNote', copy.runsNote);
    setText('openMain', copy.open);
    setText('quitLabel', copy.quit);
    setText('quitHint', copy.quitHint);
    setText('confirmTitle', copy.confirmTitle);
    setText('confirmKeep', copy.confirmKeep);
    setText('confirmStop', copy.confirmStop);
    // The dot beats only while something is running.
    byId('liveDot').classList.toggle('is-running', next.terminals > 0 || next.runs > 0);
    byId('confirmStopRow').hidden = !(next.runs > 0);
    setText('cancelQuit', copy.cancel);
    setText('confirmQuit', copy.confirmQuit);

    const items = Array.isArray(next.items) ? next.items : [];
    const list = byId('list');
    const nodes = items.map(item => rowFor(item, copy, next.locale));
    if (next.more > 0) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'more';
      more.textContent = copy.more || '';
      more.addEventListener('click', () => { void api.openMain(); });
      nodes.push(more);
    }
    setText('recentLabel', copy.recent);
    setLive('recentCount', copy.recentCount);
    const recent = byId('recent');
    const filled = recent.hidden && items.length > 0;
    // The last row takes its section with it.
    if (!items.length && !recent.hidden && painted) motion?.leave?.(recent);
    // Before the rows: they must be on the page to be compared and moved.
    recent.hidden = items.length === 0;
    const write = () => list.replaceChildren(...nodes);
    if (!motion) write();
    else motion.update(list, { items: '.row, .more', key: node => node.dataset.id || 'more', scope: opening, from: 'none', leave: items.length > 0 }, write);
    if (filled && painted) motion?.enter(recent, { from: 'none' });

    if (!painted) introduce();
    reportHeight();
    requestAnimationFrame(() => { painted = true; card.classList.add('shown'); });
  }

  // The main process sizes the window from this and waits for it before
  // revealing a freshly opened popover. The layout height: the card may still
  // be moving in.
  function reportHeight() {
    const height = Math.ceil(card.offsetHeight);
    if (height) void api.resize(height);
  }

  function setConfirm(open) {
    const appeared = open && confirmCard.hidden;
    confirmCard.hidden = !open;
    quitButton.classList.toggle('active', open);
    quitButton.setAttribute('aria-expanded', String(open));
    reportHeight();
    // It rises into its final height; it closes at once, as the window does.
    if (appeared) motion?.enter(confirmCard, { from: 'below' });
  }

  byId('openMain').addEventListener('click', () => { void api.openMain(); });
  quitButton.addEventListener('click', () => setConfirm(confirmCard.hidden));
  byId('cancelQuit').addEventListener('click', () => setConfirm(false));
  byId('confirmQuit').addEventListener('click', () => { void api.quit(); });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!confirmCard.hidden) setConfirm(false);
    else void api.dismiss();
  });

  api.onState(render);
  api.onHidden(() => {
    opening += 1;
    painted = false;
    card.classList.remove('shown');
    confirmCard.hidden = true;
    quitButton.classList.remove('active');
  });

  api.ready().then(render).catch(() => {});
})();
