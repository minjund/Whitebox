'use strict';
// The quiet controls in a message box's row (model, reasoning, speed) with their
// one menu, shared by the new-chat start screen (chat-start.js) and the chat
// panes (terminal-chat.js): the buttons, the menu, and the words for levels and speeds.
window.WhiteboxChatControls = function createChatControls({ t, esc }) {
  const svg = (path, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const ICONS = {
    down: svg('<path d="M6 9l6 6 6-6"/>', 12), next: svg('<path d="M9 6l6 6-6 6"/>', 14), back: svg('<path d="M15 6l-6 6 6 6"/>', 14), check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    model: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'),
    account: svg('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/>'),
    effort: svg('<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>'),
    permission: svg('<path d="M12 3l7 3v5.5c0 4.4-2.9 7.7-7 9.5-4.1-1.8-7-5.1-7-9.5V6l7-3z"/>'),
    options: svg('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'),
    speed: svg('<path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z"/>'), code: svg('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>'),
  };
  // An icon (all that is left of it in a narrow box), its value, and an arrow when it opens a
  // menu or a switch when it is only on or off.
  const html = (name, icon, menu = true) => `<button type="button" class="wb-chat-control" data-chat-control="${name}"${menu ? ' aria-haspopup="menu" aria-expanded="false"' : ' aria-pressed="false"'} hidden>${icon}<span></span>${menu ? ICONS.down : '<b class="wb-chat-switch" aria-hidden="true"></b>'}</button>`;
  // Claude has one fast mode, on or off; Codex lists its speeds.
  const rowHtml = () => `${html('account', ICONS.account)}${html('model', ICONS.model)}${html('effort', ICONS.effort)}${html('speed', ICONS.speed)}${html('fast', ICONS.speed, false)}`;

  // ---- Words. Levels are translated; the products' own ways of working keep their names.
  // Ultracode is on or off beside the level; Codex's ultra and persistent are levels of its own.
  const EFFORTS = { low: '낮음', medium: '보통', high: '높음', xhigh: '더 높음', max: '최대' };
  const WAYS = {
    ultra: ['Ultra', '작업을 나눠 동시에 처리해요\n사용량이 많이 들어요'],
    persistent: ['Persistent', '오래 걸리는 작업을 계속해요'],
  };
  const ULTRACODE = ['Ultracode', '여러 에이전트로 나눠서 끝까지 처리해요\n사용량이 많이 들어요'], COSTLY = ['ultra'];
  const own = (table, key) => Object.hasOwn(table, key) ? table[key] : null;
  const effortName = value => own(WAYS, value)?.[0] || (own(EFFORTS, value) ? t(EFFORTS[value]) : value);
  const speedNote = item => [item.times && t('{n}배 빠름').replace('{n}', item.times), item.runsOn && t('{model}로 실행돼요').replace('{model}', item.runsOn),
    item.extraCost ? t('추가 요금이 들어요') : item.moreUsage && t('사용량이 더 들어요')].filter(Boolean).join(' · ');
  const now = (name, value) => `${name} · ${value}`;
  // What an answer from main says a model can do, without anything malformed.
  const abilities = entry => ({
    efforts: (Array.isArray(entry?.efforts) ? entry.efforts : []).filter(value => typeof value === 'string' && value),
    defaultEffort: typeof entry?.defaultEffort === 'string' ? entry.defaultEffort : '',
    ultracode: entry?.ultracode === true,
    speeds: (Array.isArray(entry?.speeds) ? entry.speeds : []).filter(item => item && typeof item.id === 'string' && item.id),
  });
  // The levels, the ways of working last. `explicit`: the default level is picked by its own
  // name (a running chat); otherwise it is '', so a start sends nothing for it.
  function effortRows({ efforts, defaultEffort }, { explicit = false } = {}) {
    const ways = efforts.filter(value => own(WAYS, value));
    return [
      ...(explicit || efforts.includes(defaultEffort) ? [] : [{ id: '', name: t('기본') }]),
      ...efforts.filter(value => !ways.includes(value)).map(value => value === defaultEffort ? { id: explicit ? value : '', name: effortName(value), tag: t('기본') } : { id: value, name: effortName(value) }),
      ...ways.map((value, at) => ({ id: value, name: effortName(value), note: t(WAYS[value][1]), divided: !at }))];
  }
  // The current models and the one in use; the earlier ones are on a page of their own.
  function modelRows(list, value, page = '', row = item => ({ id: item.id, name: item.label || item.id })) {
    const rows = list.map(item => ({ ...row(item), earlier: item.earlier === true })), earlier = rows.filter(item => item.earlier);
    if (page) return [{ id: 'back', name: t('이전 모델'), page: '', back: true }, ...earlier];
    return [...rows.filter(item => !item.earlier || item.id === value), ...(earlier.length ? [{ id: 'earlier', name: t('이전 모델'), page: 'earlier', divided: true }] : [])];
  }
  // What an AI may do without asking: main sends the ids (src/chatPermissions.js), the words are here.
  const PERMISSIONS = {
    claude: {
      plan: ['계획만 세우기', '계획만 세우고 파일은 고치지 않아요.'], ask: ['항상 묻기', '파일을 고치거나 명령을 실행하기 전에 물어요.'],
      edits: ['편집 허용', '파일은 묻지 않고 고치고, 그 밖의 일은 물어요.'], auto: ['자동', 'Claude가 판단해서 진행하고, 위험해 보이는 일은 막아요.'],
      bypass: ['권한 우회', '묻지 않고 파일을 고치고 명령을 실행해요. 믿을 수 있는 폴더에서만 쓰세요.'],
    },
    codex: {
      'read-only': ['읽기만', '파일을 읽기만 하고, 그 밖의 일은 물어요.'], ask: ['필요할 때 묻기', '작업 폴더 안에서는 고치고, 벗어나는 일은 물어요.'],
      auto: ['자동 검토', '작업 폴더 안에서는 고치고, 벗어나는 일은 자동 검토가 정해요.'],
      bypass: ['권한 우회', '확인도 샌드박스도 없이 이 컴퓨터에서 실행해요. 믿을 수 있는 폴더에서만 쓰세요.'],
    },
  };
  // An id that is not known here goes by its own name.
  const permissionWords = (provider, id) => { const [name, note] = own(PERMISSIONS[provider] || {}, id) || []; return { name: name ? t(name) : id, note: note ? t(note) : '' }; };
  const speedRows = speeds => [{ id: '', name: t('표준') }, ...speeds.map(item => ({ id: item.id, name: item.label || item.id, note: speedNote(item) }))];
  // The switch under the levels.
  const ultracodeRow = on => ({ id: 'ultracode', name: ULTRACODE[0], note: t(ULTRACODE[1]), toggle: true, on, divided: true });
  // How the reasoning button looks with this level ('' = not known).
  const effortLook = (value, ultracode = false) => {
    const name = value ? effortName(value) : '', both = [name, ultracode && ULTRACODE[0]].filter(Boolean).join(' · ');
    return { text: both || t('추론 강도'), around: value && !own(WAYS, value) ? t('추론 {value}') : undefined, title: both ? now(t('추론 강도'), both) : t('추론 강도'), costly: ultracode || COSTLY.includes(value) };
  };

  // ---- The controls inside `node`. `menus[name](page)` gives { label, value, rows, note, pick };
  // a row with a `page` turns to that page of the menu ('' = the first).
  // `press(name)` returns true for a press it handled itself; `refused(name)` hears of one that
  // does nothing now (see `off` below). One menu serves them all: it
  // sits in the top layer, so no pane cuts it, and is redrawn if its list arrives late.
  let count = 0;
  function attach({ node, input, menus, press = () => false, refused = () => {} }) {
    const key = `wbChatMenu${++count}-${Math.random().toString(36).slice(2, 8)}`;
    const menu = document.createElement('div');
    Object.assign(menu, { className: 'wb-chat-menu', popover: 'manual', tabIndex: -1 });
    menu.setAttribute('role', 'menu');
    node.append(menu);
    const button = name => node.querySelector(`[data-chat-control="${name}"]`);
    const rowsOf = () => [...menu.querySelectorAll('[data-chat-row]')];
    let opened = '', page = '', active = 0, drawn = '';
    const outside = event => { if (!menu.contains(event.target) && !button(opened)?.contains(event.target)) close(); };
    function close() {
      if (!opened) return;
      const held = menu.contains(document.activeElement);
      button(opened)?.setAttribute('aria-expanded', 'false'); opened = '';
      window.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', close);
      // The menu is gone at once, for the choice, the keys and the focus; its picture fades.
      if (menu.matches(':popover-open')) { window.WhiteboxMotion?.leave(menu); menu.hidePopover(); }
      menu.removeAttribute('aria-label'); menu.removeAttribute('aria-activedescendant'); menu.innerHTML = ''; // Its words belong to the language it was opened in.
      if (held) input.focus({ preventScroll: true });
    }
    function activate(index) {
      const rows = rowsOf();
      active = Math.max(0, Math.min(rows.length - 1, index));
      rows.forEach((row, at) => row.classList.toggle('is-active', at === active));
      menu.setAttribute('aria-activedescendant', rows[active]?.id || '');
      rows[active]?.scrollIntoView({ block: 'nearest' });
    }
    // A long path loses its middle: the last folder is what tells it apart.
    function pathHtml(path) {
      const [, head, tail] = /^(.*?)([\\/][^\\/]*[\\/]?)?$/u.exec(path);
      return `<small class="is-path" title="${esc(path)}"><span>${esc(head)}</span><span>${esc(tail || '')}</span></small>`;
    }
    // A row with `action` does something at once, so none starts out active: it takes a click on
    // the row itself, or an arrow key and then Enter. Pressing its button twice does nothing.
    function redraw() {
      if (!opened) return;
      // The workspace moves a pane when it lays the panes out again, and the browser closes a
      // moved popover: back with its focus, or closed for good when its button is off the screen.
      const moved = !menu.matches(':popover-open');
      if (moved && !button(opened).getClientRects().length) { close(); return; }
      if (moved) { menu.showPopover(); place(); if (document.activeElement === document.body) menu.focus({ preventScroll: true }); }
      const { label, value, rows, note } = menus[opened](page);
      const content = `${rows.map((row, at) => `${row.divided ? '<hr>' : ''}<div ${row.action ? 'role="menuitem"' : row.page !== undefined ? 'role="menuitem" class="is-page"' : row.toggle ? `role="menuitemcheckbox" aria-checked="${row.on}"` : `role="menuitemradio" aria-checked="${row.id === value}"`} id="${key}-${at}" data-chat-row="${esc(row.id)}"${row.danger ? ' data-danger' : ''}>${row.back ? ICONS.back : ''}<span><b>${esc(row.name)}</b>${row.tag ? ` <i>${esc(row.tag)}</i>` : ''}${row.path ? pathHtml(row.note) : row.note ? `<small>${esc(row.note)}</small>` : ''}</span>${row.action || row.back ? '' : row.page ? ICONS.next : row.toggle ? '<b class="wb-chat-switch" aria-hidden="true"></b>' : ICONS.check}</div>`).join('')}${note ? `<p>${esc(note)}</p>` : ''}`;
      menu.setAttribute('aria-label', label);
      if (menu.dataset.html === content) return;
      menu.innerHTML = content; menu.dataset.html = content;
      // The same rows in other words (the language changed): the active one stays active.
      const same = drawn === JSON.stringify(rows.map(row => row.id)), was = active;
      drawn = JSON.stringify(rows.map(row => row.id));
      active = -1; menu.removeAttribute('aria-activedescendant');
      if (same) { if (was >= 0) activate(was); }
      else if (!rows.some(row => row.action)) activate(Math.max(page ? 1 : 0, rows.findIndex(row => row.id === value)));
      place();
    }
    // Under its button when it fits there (the text above stays readable), else on the side with more room.
    function place() {
      const box = button(opened).getBoundingClientRect(), gap = 6, edge = 8;
      Object.assign(menu.style, { left: '0px', top: '0px', maxHeight: 'none' });
      const width = menu.offsetWidth, height = menu.offsetHeight, below = innerHeight - box.bottom - gap - edge, above = box.top - gap - edge;
      const down = height <= below || below >= above, shown = Math.min(height, down ? below : above);
      const left = button(opened).matches('.wb-start-context > *, [data-chat-control=options]') ? box.left : box.right - width;
      Object.assign(menu.style, { left: `${Math.max(edge, Math.min(left, innerWidth - width - edge))}px`, top: `${down ? box.bottom + gap : box.top - gap - shown}px`, maxHeight: `${shown}px` });
    }
    function open(name) {
      close();
      opened = name; page = ''; menu.dataset.html = ''; drawn = '';
      button(name).setAttribute('aria-expanded', 'true');
      window.addEventListener('pointerdown', outside, true); window.addEventListener('resize', close);
      menu.showPopover(); redraw(); menu.focus({ preventScroll: true });
      if (opened) window.WhiteboxMotion?.enter(menu, { from: menu.getBoundingClientRect().top < button(name).getBoundingClientRect().top ? 'below' : 'above' });
    }
    // Another page of the same menu; back on the first one, the row that led there is active.
    function turn(to) {
      page = to; redraw();
      if (!to) activate(rowsOf().findIndex(row => row.matches('.is-page')));
    }
    // Picked with the keyboard, the focus stays on the button for the next choice; with the mouse it goes back to the text.
    function pickRow(row, byKey) {
      const { pick, rows } = menus[opened](page), from = button(opened), leads = rows.find(item => item.page !== undefined && item.id === row.dataset.chatRow);
      if (leads) { turn(leads.page); return; }
      // A switch is seen to move: the menu stays, unless the change makes it wait (`off`).
      if (rows.some(item => item.toggle && item.id === row.dataset.chatRow)) { pick(row.dataset.chatRow); redraw(); return; }
      close(); (byKey ? from : input).focus(); pick(row.dataset.chatRow);
    }
    function pressed(name) {
      if (button(name).getAttribute('aria-disabled') === 'true') { refused(name); return; }
      if (opened === name) close();
      else if (!press(name)) open(name);
    }
    menu.addEventListener('keydown', event => {
      const move = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: Infinity }[event.key];
      if (move !== undefined) activate(move);
      else if (event.key === 'Enter' || event.key === ' ') { if (active >= 0) pickRow(rowsOf()[active], true); }
      else if (event.key === 'ArrowRight' && !page && rowsOf()[active]?.matches('.is-page')) pickRow(rowsOf()[active], true);
      else if (event.key === 'ArrowLeft' && page) turn('');
      else if (event.key === 'Escape' || event.key === 'Tab') { const from = button(opened); close(); from.focus(); }
      else return;
      // Escape closes the menu only, not what is under it.
      event.preventDefault(); event.stopPropagation();
    });
    menu.addEventListener('pointermove', event => { const at = rowsOf().indexOf(event.target.closest('[role=menuitemradio], [role=menuitemcheckbox], .is-page')); if (at >= 0 && at !== active) activate(at); });
    menu.addEventListener('click', event => { const row = event.target.closest('[data-chat-row]'); if (row) pickRow(row); });
    node.addEventListener('click', event => { const name = event.target.closest('[data-chat-control]')?.dataset.chatControl; if (name) pressed(name); });
    node.addEventListener('keydown', event => {
      const name = event.target.closest?.('[data-chat-control][aria-haspopup]')?.dataset.chatControl;
      if (name && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); if (opened !== name) pressed(name); }
    });
    // `changed`: not the default, so in the normal text colour; `costly`: in the accent;
    // `danger`: nothing asks before it acts.
    // `off`: why it cannot be pressed now (it stays readable and focusable); `waiting`: its change is on the way.
    function draw(name, { shown = true, text, around = '{value}', title, changed = false, costly = false, danger = false, off = '', waiting = false }) {
      const target = button(name), label = [title || text, off].filter(Boolean).join(' · ');
      target.hidden = !shown;
      // The words around the value ("추론") go first when the box is narrow.
      const content = around.split('{value}').map(part => part && `<i>${esc(part)}</i>`).join(esc(text)), words = target.querySelector('span');
      if (words.dataset.html !== content) {
        const old = words.dataset.html && !target.hidden ? words.textContent : '';
        words.innerHTML = content; words.dataset.html = content;
        // Another model's name comes in; the levels and switches are seen where they are picked.
        if (name === 'model') window.WhiteboxMotion?.value(words, old);
      }
      if (target.title !== label) { target.title = label; target.setAttribute('aria-label', label); }
      target.classList.toggle('is-changed', changed); target.classList.toggle('is-costly', costly); target.classList.toggle('is-danger', danger); target.classList.toggle('is-waiting', waiting);
      target.setAttribute('aria-disabled', String(Boolean(off))); target.setAttribute('aria-busy', String(waiting));
      if (target.hasAttribute('aria-pressed')) target.setAttribute('aria-pressed', String(changed || costly));
      if (opened === name && (off || !shown)) close();
    }
    return { draw, redraw, open, close };
  }
  return { ICONS, html, rowHtml, abilities, effortName, effortRows, modelRows, ultracodeRow, effortLook, speedNote, speedRows, permissionWords, now, attach };
};
