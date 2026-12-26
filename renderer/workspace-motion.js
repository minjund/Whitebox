'use strict';
// What moves in the main workspace, and what is the same thing after a redraw.
// The drawing code calls these around its own writes; everything here is only
// the picture (docs/MOTION.md, rows SIDE, DRAG, WS, DLG, SET, TRASH).
window.WhiteboxWorkspaceMotion = function createWorkspaceMotion({ root, ready }) {
  const M = window.WhiteboxMotion;
  // Restoring at startup draws many times before the workspace is ready: all of it is the first picture.
  const redraw = (container, name, options, write) => M.update(container, { ...options, scope: name, quiet: options.quiet || !ready() }, write);

  // ---- Sidebar ----
  const MARKS = new Set(['needs-review', 'waiting', 'working', 'failed']); // the only states drawn with a mark
  const terminalOf = node => node.closest('.wb-instance-row')?.querySelector('[data-instance]')?.dataset.instance || '';
  function sidebarKey(node) {
    if (node.dataset.projectId) return `project:${node.dataset.projectId}`;
    if (node.dataset.dropPanel) return `panel:${node.dataset.dropPanel}`;
    if (node.matches('.wb-instance-row')) return `terminal:${terminalOf(node)}`;
    if (node.matches('.wb-terminal-state')) return MARKS.has(node.dataset.state) ? `state:${terminalOf(node)}:${node.dataset.state}` : '';
    if (node.matches('.wb-background-badge')) return `badge:${terminalOf(node)}:${node.dataset.backgroundKind}`;
    // The end of a project row: only a spinner or a dot is news, a number just changes.
    const marks = [...node.children].filter(mark => mark.tagName === 'I').map(mark => mark.className).join(' ');
    return marks && `meta:${node.closest('[data-project-id]')?.dataset.projectId}:${marks}`;
  }
  const ITEMS = '[data-project-id], .wb-panel-group, .wb-instance-row, .wb-terminal-state, .wb-background-badge, .wb-space-meta';
  const small = node => node.matches('span, button') ? 'none' : 'above';
  const chevrons = new Map(); // project id -> its turning chevron
  // project id -> its rows being uncovered: in step with the projects below, which slide down over them.
  const opening = new Map();
  const COVERED = 'inset(-10px -20px 100% -20px)', OPEN = 'inset(-10px -20px 0% -20px)', STEP = { duration: 'slow', easing: 'move' }, LEAD = 17;
  // project id -> the picture of its rows being covered again, the same way back
  const closing = new Map();
  // A list that grew shows its new rows only as far as what is below it has moved
  // down, or the texts of both would lie on each other. `by`: px still covered.
  const cover = by => `inset(-10px -20px ${by}px -20px)`;
  const covered = animation => (animation?.playState === 'running' ? parseFloat(getComputedStyle(animation.effect.target).clipPath.split(' ')[2]) || 0 : 0);
  const growing = new Map(); // project, panel or node -> Animation
  function uncover(key, node, by) {
    growing.get(key)?.cancel(); growing.delete(key);
    const animation = by >= 1 && M.play(node, [{ clipPath: cover(by) }, { clipPath: cover(0) }], STEP);
    if (animation) growing.set(key, animation);
  }
  const GROWS = '.wb-project-terminals, .wb-panel-group', rowsIn = node => node.querySelectorAll('.wb-panel-group, .wb-instance-row').length;
  const growKey = node => (node.dataset.dropPanel ? `panel:${node.dataset.dropPanel}` : `project:${node.dataset.projectTerminals}`);
  const clipOf = animation => (animation?.playState === 'running' ? getComputedStyle(animation.effect.target).clipPath : '');
  const COUNTS = '.wb-panel-count, .wb-meta-count, .wb-background-badge span';
  // `closes`: project id => it will be closed after this write.
  function sidebar(container, { quiet = false, closes = () => false } = {}, write) {
    const toggles = () => container.querySelectorAll('[data-toggle-project]');
    const before = new Map();
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, open = button.getAttribute('aria-expanded') === 'true', turning = chevrons.get(id)?.playState === 'running';
      const rows = open && !quiet && ready() && closes(id) && button.closest('.wb-project').querySelector('.wb-project-terminals');
      if (rows) {
        const picture = M.leave(rows, { ...STEP, frames: [{ clipPath: clipOf(opening.get(id)) || OPEN }, { clipPath: COVERED }] });
        // What slides up is drawn up to a frame ahead of the edge that covers the rows: the edge starts that much earlier.
        if (picture) picture.currentTime = LEAD;
        closing.set(id, picture);
      }
      before.set(id, { open, frames: opening.get(id)?.effect.getKeyframes().map(({ clipPath }) => ({ clipPath })),
        uncovered: opening.get(id)?.playState === 'running' ? opening.get(id).currentTime : null,
        turned: turning ? parseFloat(getComputedStyle(button.querySelector('.wb-icon')).rotate) || 0 : 0 });
    }
    const heights = new Map();
    if (!quiet && ready()) for (const node of container.querySelectorAll(GROWS)) {
      const height = node.offsetHeight, rest = covered(growing.get(growKey(node)));
      if (height) heights.set(growKey(node), { height: height - rest, rows: rowsIn(node), rest });
    }
    chevrons.clear(); opening.clear();
    redraw(container, 'sidebar', { items: ITEMS, key: sidebarKey, from: small, quiet, values: COUNTS,
      leave: node => !closes(node.closest('[data-project-id]')?.dataset.projectId) }, write);
    if (quiet || !ready()) return;
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, was = before.get(id), open = button.getAttribute('aria-expanded') === 'true';
      if (!was) continue;
      if (open && (!was.open || was.uncovered !== null)) {
        const from = clipOf(closing.get(id)) || COVERED; closing.get(id)?.cancel(); closing.delete(id);
        const uncover = M.play(button.closest('.wb-project').querySelector('.wb-project-terminals'), was.open && was.frames || [{ clipPath: from }, { clipPath: OPEN }], STEP);
        if (uncover) { opening.set(id, uncover); if (was.open) uncover.currentTime = was.uncovered; }
      }
      // The angle the eye saw last, measured from where the chevron now rests.
      const angle = (was.open ? 90 : 0) + was.turned - (open ? 90 : 0);
      const animation = angle && M.play(button.querySelector('.wb-icon'), [{ rotate: `${angle}deg` }, { rotate: '0deg' }]);
      if (animation) chevrons.set(id, animation);
    }
    for (const node of container.querySelectorAll(GROWS)) {
      const key = growKey(node), was = heights.get(key);
      // Only rows that came, or are still on their way: a mark that makes a row taller covers nothing.
      if (was && !opening.has(node.dataset.projectTerminals) && (was.rest || rowsIn(node) > was.rows)) uncover(key, node, node.offsetHeight - was.height);
    }
  }
  // The lists show which terminal and group is selected. The class is there at
  // once; the light behind the terminal's row comes from the row before, those of
  // its project and panel come up in place.
  // Parts that stay in the page around a list that grows or shrinks move along
  // with it, in step with its own rows. `from` is the part that keeps its place.
  const along = new Map(); // node -> Animation
  function moveAlong(nodes, from, still, write, grown = from) {
    const place = node => node.getBoundingClientRect().top - (from ? from.getBoundingClientRect().top : 0);
    const was = still ? null : nodes.map(node => (node.getClientRects().length ? place(node) : null));
    write();
    if (!was) return;
    for (const node of nodes) { along.get(node)?.cancel(); along.delete(node); }
    const moved = nodes.map((node, index) => (was[index] === null || !node.getClientRects().length ? 0 : was[index] - place(node)));
    nodes.forEach((node, index) => {
      const animation = Math.abs(moved[index]) >= 1 && M.play(node, [{ translate: `0px ${moved[index]}px` }, { translate: '0px 0px' }], STEP);
      if (animation) along.set(node, animation);
    });
    if (grown) uncover(grown, grown, -Math.min(0, ...moved));
  }
  const selected = new Map(); // selector -> id of the last selected one
  function selection(container, { quiet = false } = {}, write) {
    const still = quiet || !ready();
    const [first, ...others] = [...container.children].slice([...container.children].findIndex(node => node.id === 'wbSpaces'));
    moveAlong(others, first, still, () => M.travel(container, { selected: '.wb-instance.active', scope: 'sidebar', quiet: still }, write));
    for (const [selector, id] of [['.wb-space-row:has(.wb-space.active)', node => node.querySelector('.wb-space').dataset.space], ['.wb-panel-group.active > .wb-panel-head', node => node.dataset.panelHead]]) {
      const node = container.querySelector(selector), now = node && id(node), was = selected.get(selector);
      if (!node) continue; // filtered out for now
      selected.set(selector, now);
      if (was && was !== now && !still) M.play(node, [{ backgroundColor: 'transparent' }, {}]);
    }
  }
  function groupKey(node) {
    if (node.dataset.groupRow) return `group:${node.dataset.groupRow}`;
    if (node.matches('.wb-group-menu')) return `menu:${node.closest('[data-group-row]')?.dataset.groupRow}`;
    return 'heading';
  }
  // `bornAt`: group id -> when its highlight began. The highlight is a class in
  // the markup, so a redraw meanwhile would start it over: put it back in time.
  // `none`: no group is left, and the whole section goes.
  function groups(section, bornAt, { none = false } = {}, write) {
    if (none && ready()) M.leave(section);
    // Below it, the projects make room.
    moveAlong([root.querySelector('.wb-sidebar-scroll')], null, !ready(), () => M.travel(section, { selected: '.wb-group-row.active', scope: 'groups', quiet: !ready() }, () => {
      redraw(section, 'groups', { items: '[data-group-row], .wb-group-menu, .wb-side-heading', key: groupKey, leave: true, values: '.wb-side-heading small, .wb-group-copy small' }, write);
    }), section);
    for (const row of section.querySelectorAll('.wb-group-row.is-born')) {
      const passed = Date.now() - bornAt(row.dataset.groupRow);
      for (const animation of row.getAnimations({ subtree: true })) {
        if (/^wb-group-born/u.test(animation.animationName || '')) animation.currentTime = passed;
        else if (animation.effect?.target === row) animation.cancel(); // it has its own arrival
      }
    }
  }
  // The columns take their size at once; the sidebar itself comes in from its side.
  let sidebarWas = true;
  // Just before the button hides it: a picture goes to that side. "넓게 보기" hides it too, there everything changes at once.
  function sidebarHides() { if (sidebarWas && ready()) M.leave(root.querySelector('.wb-sidebar'), { to: 'left' }); }
  function sidebarShown() {
    const shown = !root.classList.contains('sidebar-hidden') && !root.classList.contains('terminal-expanded');
    if (shown && !sidebarWas && ready()) M.enter(root.querySelector('.wb-sidebar'), { from: 'left' });
    sidebarWas = shown;
  }

  // ---- Terminals on the canvas ----
  // Every render takes all panes out and puts them back, so M.update does not
  // fit: a pane that keeps its place keeps its motion, one that changes place
  // slides at its final size, and one that changes size is simply there
  // (a terminal is drawn once, at the size it ends up with).
  const sliding = new Map(); // terminal id -> { node, animation, enter }
  let onCanvas = new Set(), screenWas = '', composing = false;
  for (const type of ['compositionstart', 'compositionupdate']) root.addEventListener(type, () => { composing = true; for (const [id, item] of sliding) if (item.grow) stop(id); }, true);
  root.addEventListener('compositionend', () => { composing = false; }, true);
  // Places count from the canvas's own corner: with the sidebar the whole canvas moves (SIDE-21), and that is no change of a pane.
  function panePlaces(canvas) {
    const result = new Map(), at = canvas.getBoundingClientRect();
    for (const node of canvas.querySelectorAll('.wb-pane')) {
      const id = node.dataset.terminalId, rect = node.getBoundingClientRect();
      if (!rect.width) continue;
      const running = sliding.get(id)?.animation.playState === 'running';
      const [dx = 0, dy = 0] = running ? (getComputedStyle(node).translate.match(/-?[\d.]+/gu) || []).map(Number) : [];
      result.set(id, { node, dx, dy, x: rect.left - at.left - dx, y: rect.top - at.top - dy, w: rect.width, h: rect.height, seen: seen(node, running && sliding.get(id).grow, { x: rect.left - at.left, y: rect.top - at.top, w: rect.width, h: rect.height }) });
    }
    return result;
  }
  // The part of a pane that is to be seen.
  function seen(node, clipped, box) {
    const cut = clipped ? (getComputedStyle(node).clipPath.match(/-?[\d.]+(?=px)/gu) || []).map(Number) : [];
    const [top = 0, right = top, bottom = top, left = right] = cut, most = value => Math.max(0, value);
    return { left: box.x + most(left), top: box.y + most(top), right: box.x + box.w - most(right), bottom: box.y + box.h - most(bottom), full: box };
  }
  // A pane that got bigger opens from its old place to its new one. Its terminal has
  // the final size from the start, and is only uncovered: nothing is stretched.
  function growth(was, now) {
    const { x, y, w, h } = now.seen.full, edge = value => (value > 1 ? value : -RING);
    const cut = [was.seen.top - y, x + w - was.seen.right, y + h - was.seen.bottom, was.seen.left - x];
    if (cut.some(value => value < -1) || !cut.some(value => value > 1)) return null;
    return [{ clipPath: `inset(${cut.map(value => `${edge(value)}px`).join(' ')})` }, { clipPath: `inset(${-RING}px ${-RING}px ${-RING}px ${-RING}px)` }];
  }
  const RING = 2; // the ring of the selected pane lies outside of it
  const near = (one, other) => Math.abs(one - other) <= Math.max(one, other) * .2;
  function sideOf(node) {
    const split = node.parentElement;
    if (!split?.classList.contains('wb-split')) return 'none';
    const first = split.firstElementChild === node;
    return split.classList.contains('wb-split-row') ? first ? 'left' : 'right' : first ? 'above' : 'below';
  }
  // The first message of a new chat (chat-start.js): the message and the message box
  // go from where they are on the start screen to their places in the new chat.
  function sentFrom(canvas) {
    const start = canvas.querySelector('.wb-chat-start.is-sending'), place = selector => start?.querySelector(selector)?.getBoundingClientRect();
    return start && { bubble: place('.wb-chat-bubble'), box: place('form') };
  }
  function carry(pane, sent) {
    const chat = pane.querySelector(':scope > .wb-chat:not([hidden])'), log = chat?.querySelector('.wb-chat-log'), bubble = log?.querySelector('.is-pending .wb-chat-bubble')?.getBoundingClientRect(), form = chat?.querySelector('.wb-chat-composer'), box = form?.getBoundingClientRect();
    if (!sent?.bubble?.width || !bubble?.width || !box?.width) return false;
    const way = (x, y) => [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }];
    // The log itself, not the bubble in it: that is written again meanwhile.
    // Over the box, which is drawn after it, and without its own background, which would hide the box.
    const over = { zIndex: 1, backgroundColor: 'transparent' };
    calmly([M.play(log, [over, over], STEP), M.play(log, way(sent.bubble.right - bubble.right, sent.bubble.top - bubble.top), STEP), M.play(form, way(sent.box.left + sent.box.width / 2 - box.left - box.width / 2, sent.box.top - box.top), STEP),
      M.play(pane, [{ borderColor: 'transparent', boxShadow: 'none' }, {}], STEP), M.enter(pane.querySelector(':scope > header'), { from: 'none', duration: 'slow' })]);
    return true;
  }
  // Starting the first terminal keeps the page busy for some 0.3 s, and a motion begun
  // before that would be over unseen: it stays at its first picture until frames come
  // again. Only the picture waits, and never longer than the timer.
  function calmly(animations) {
    const list = animations.filter(Boolean);
    if (!list.length) return;
    let last = performance.now(), calm = 0, begun = false;
    const begin = () => { if (begun) return; begun = true; clearTimeout(late); for (const item of list) if (item.playState === 'paused') item.play(); };
    const late = setTimeout(begin, 600);
    const look = () => { const now = performance.now(); calm = now - last < 40 ? calm + 1 : 0; last = now; if (calm > 1) begin(); else if (!begun) requestAnimationFrame(look); };
    for (const item of list) item.pause();
    requestAnimationFrame(look);
  }
  function stop(id) { sliding.get(id)?.animation.cancel(); sliding.delete(id); }
  // `still`: the panes are being held (a divider), so they only take their places.
  function panes(canvas, { screen, still = false }, write) {
    const quiet = still || composing || !ready() || M.reduced();
    const before = quiet ? null : panePlaces(canvas), known = onCanvas, sent = quiet ? null : sentFrom(canvas);
    // The first-run choice was made: its picture goes while the next screen comes.
    if (!quiet && screenWas === 'choice' && screen() !== 'choice') M.leave(canvas.querySelector('.wb-first-run-body'));
    write();
    composing = false; // putting the pane back ends it, sometimes without an event; one that goes on says so
    const nodes = [...canvas.querySelectorAll('.wb-pane')];
    onCanvas = new Set(nodes.map(node => node.dataset.terminalId));
    const screenNow = screen();
    if (quiet) for (const id of [...sliding.keys()]) stop(id);
    else {
      const after = panePlaces(canvas), stays = [...after.keys()].some(id => known.has(id)), play = [];
      for (const id of [...sliding.keys()]) if (!after.has(id) || sliding.get(id).node !== after.get(id).node) stop(id);
      for (const [id, now] of after) {
        const was = before.get(id);
        if (!was) { if (!known.has(id) && !carry(now.node, sent)) play.push([id, now.node, true, () => stays ? M.enter(now.node, { from: sideOf(now.node) }) : M.enter(now.node, { from: 'none', duration: 'fast' })]); continue; }
        // Same place and size: what is running goes on.
        if (Math.abs(was.x - now.x) + Math.abs(was.y - now.y) < 1 && Math.abs(was.w - now.w) + Math.abs(was.h - now.h) < 1) continue;
        const x = was.x + was.dx - now.x, y = was.y + was.dy - now.y;
        stop(id);
        if (near(was.w, now.w) && near(was.h, now.h)) play.push([id, now.node, false, () => M.play(now.node, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: 'slow', easing: 'move' })]);
        else { const frames = growth(was, now); if (frames) play.push([id, now.node, false, () => M.play(now.node, frames, STEP), true]); }
      }
      for (const [id, node, enter, start, grow] of play) {
        const animation = start();
        if (animation) sliding.set(id, { node, animation, enter, grow });
        // The splits cut off what is outside them; not while a pane passes from one to another.
        if (animation && !enter && !grow) for (let split = node.parentElement; split && split !== canvas; split = split.parentElement) M.play(split, [{ overflow: 'visible' }, { overflow: 'visible' }], { duration: 'slow' });
      }
      // An empty or waiting screen comes in once, not with every render.
      if (screenNow && screenNow !== screenWas) M.stagger((canvas.querySelector(':scope > .wb-chat-start > .wb-start-body') || canvas.firstElementChild)?.children || [], { from: 'none' });
    }
    screenWas = screenNow;
    for (const mark of canvas.querySelectorAll('.wb-creating, .wb-pane > header .wb-pane-state[data-state=working]')) M.keepBeat(mark);
    sidebarShown();
  }
  // A state mark that stays in the page: a new state fades in, the same one is left alone.
  function mark(node, state) {
    const changed = node.dataset.state !== state;
    if (!changed && node.firstElementChild) return;
    node.innerHTML = '<i aria-hidden="true"></i>';
    const first = !node.dataset.state;
    node.dataset.state = state;
    M.keepBeat(node);
    if (!first && MARKS.has(state) && ready()) M.enter(node.firstElementChild, { from: 'none', duration: 'fast' });
  }

  // ---- Lists in dialogs and popovers ----
  // `opened`: false while it is being drawn for opening, which is its first picture.
  function list(container, { items, key, scope = '', opened, values = '' }, write) {
    M.update(container, { items, key, scope, quiet: !opened || !ready(), leave: true, values, from: node => key(node) === 'empty' ? 'none' : 'above' }, write);
  }

  // ---- Something that stays in the page and takes space in it ----
  function appear(node, shown, options = { from: 'none' }) {
    const arrives = shown && node.hidden;
    if (!shown && !node.hidden && ready()) M.leave(node);
    node.hidden = !shown;
    if (arrives && ready()) M.enter(node, options);
  }
  // Where the person is: the name comes up when it is another place, not when the same place gets another title.
  const places = new Map(); // node -> id
  function here(node, id) {
    const was = places.get(node);
    places.set(node, id);
    if (was !== undefined && was !== id && ready()) M.enter(node, { from: 'none' });
  }
  // One line about the selected terminal, written again: only a new state mark of the same terminal is news.
  function status(node, id, write) {
    redraw(node, id, { items: '.wb-terminal-state', key: item => (MARKS.has(item.dataset.state) ? item.dataset.state : ''), from: 'none' }, write);
  }
  // A list in a dialog that has just been opened.
  function opened(nodes) { if (ready()) M.stagger(nodes, { from: 'above' }); }
  // Sections of the settings: the light in the list travels, the parts of the new
  // page come one after the other. The old page is gone at once: two texts in one
  // place could not be read.
  function section(nav, pages, name, write) {
    const old = pages.find(page => !page.hidden)?.dataset.settingsPage;
    M.travel(nav, { selected: '[aria-current=page]', scope: 'settings', quiet: !ready() || !nav.getClientRects().length }, write);
    if (old !== name) opened(pages.find(page => page.dataset.settingsPage === name)?.children || []);
  }
  // A count or a short status word.
  function text(node, value) {
    const before = node.textContent, now = String(value);
    if (before === now) return;
    node.textContent = now;
    if (ready() && !node.hidden) M.value(node, before);
  }

  return { sidebar, groups, sidebarShown, panes, mark, list, appear, selection, text, sidebarHides, here, status, opened, section };
};
