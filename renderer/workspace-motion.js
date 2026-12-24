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
    const marks = [...node.children].map(mark => mark.className).join(' ');
    return marks && `meta:${node.closest('[data-project-id]')?.dataset.projectId}:${marks}`;
  }
  const ITEMS = '[data-project-id], .wb-panel-group, .wb-instance-row, .wb-terminal-state, .wb-background-badge, .wb-space-meta';
  const small = node => node.matches('span, button') ? 'none' : 'above';
  const chevrons = new Map(); // project id -> its turning chevron
  // project id -> its rows being uncovered: in step with the projects below, which slide down over them.
  const opening = new Map();
  const UNCOVER = [{ clipPath: 'inset(-10px -20px 100% -20px)' }, { clipPath: 'inset(-10px -20px 0% -20px)' }];
  function sidebar(container, { quiet = false } = {}, write) {
    const toggles = () => container.querySelectorAll('[data-toggle-project]');
    const before = new Map();
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, turning = chevrons.get(id)?.playState === 'running';
      before.set(id, { open: button.getAttribute('aria-expanded') === 'true',
        uncovered: opening.get(id)?.playState === 'running' ? opening.get(id).currentTime : null,
        turned: turning ? parseFloat(getComputedStyle(button.querySelector('.wb-icon')).rotate) || 0 : 0 });
    }
    chevrons.clear(); opening.clear();
    redraw(container, 'sidebar', { items: ITEMS, key: sidebarKey, from: small, quiet }, write);
    if (quiet || !ready()) return;
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, was = before.get(id), open = button.getAttribute('aria-expanded') === 'true';
      if (!was) continue;
      if (open && (!was.open || was.uncovered !== null)) {
        const uncover = M.play(button.closest('.wb-project').querySelector('.wb-project-terminals'), UNCOVER, { duration: 'slow', easing: 'move' });
        if (uncover) { opening.set(id, uncover); if (was.open) uncover.currentTime = was.uncovered; }
      }
      // The angle the eye saw last, measured from where the chevron now rests.
      const from = (was.open ? 90 : 0) + was.turned - (open ? 90 : 0);
      const animation = from && M.play(button.querySelector('.wb-icon'), [{ rotate: `${from}deg` }, { rotate: '0deg' }]);
      if (animation) chevrons.set(id, animation);
    }
  }
  function groupKey(node) {
    if (node.dataset.groupRow) return `group:${node.dataset.groupRow}`;
    if (node.matches('.wb-group-menu')) return `menu:${node.closest('[data-group-row]')?.dataset.groupRow}`;
    return 'heading';
  }
  // `bornAt`: group id -> when its highlight began. The highlight is a class in
  // the markup, so a redraw meanwhile would start it over: put it back in time.
  function groups(section, bornAt, write) {
    redraw(section, 'groups', { items: '[data-group-row], .wb-group-menu, .wb-side-heading', key: groupKey }, write);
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
  for (const type of ['compositionstart', 'compositionupdate']) root.addEventListener(type, () => { composing = true; }, true);
  root.addEventListener('compositionend', () => { composing = false; }, true);
  function panePlaces(canvas) {
    const result = new Map();
    for (const node of canvas.querySelectorAll('.wb-pane')) {
      const id = node.dataset.terminalId, rect = node.getBoundingClientRect();
      if (!rect.width) continue;
      const running = sliding.get(id)?.animation.playState === 'running';
      const [dx = 0, dy = 0] = running ? (getComputedStyle(node).translate.match(/-?[\d.]+/gu) || []).map(Number) : [];
      result.set(id, { node, dx, dy, x: rect.left - dx, y: rect.top - dy, w: rect.width, h: rect.height });
    }
    return result;
  }
  const near = (one, other) => Math.abs(one - other) <= Math.max(one, other) * .2;
  function sideOf(node) {
    const split = node.parentElement;
    if (!split?.classList.contains('wb-split')) return 'none';
    const first = split.firstElementChild === node;
    return split.classList.contains('wb-split-row') ? first ? 'left' : 'right' : first ? 'above' : 'below';
  }
  function stop(id) { sliding.get(id)?.animation.cancel(); sliding.delete(id); }
  // `still`: the panes are being held (a divider), so they only take their places.
  function panes(canvas, { screen, still = false }, write) {
    const quiet = still || composing || !ready() || M.reduced();
    const before = quiet ? null : panePlaces(canvas), known = onCanvas;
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
        if (!was) { if (!known.has(id)) play.push([id, now.node, true, () => stays ? M.enter(now.node, { from: sideOf(now.node) }) : M.enter(now.node, { from: 'none', duration: 'fast' })]); continue; }
        if (Math.abs(was.x - now.x) + Math.abs(was.y - now.y) < 1) continue; // same place: what is running goes on
        const x = was.x + was.dx - now.x, y = was.y + was.dy - now.y;
        stop(id);
        if (near(was.w, now.w) && near(was.h, now.h)) play.push([id, now.node, false, () => M.play(now.node, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: 'slow', easing: 'move' })]);
      }
      for (const [id, node, enter, start] of play) {
        const animation = start();
        if (animation) sliding.set(id, { node, animation, enter });
        // The splits cut off what is outside them; not while a pane passes from one to another.
        if (animation && !enter) for (let split = node.parentElement; split && split !== canvas; split = split.parentElement) M.play(split, [{ overflow: 'visible' }, { overflow: 'visible' }], { duration: 'slow' });
      }
      // An empty or waiting screen comes in once, not with every render.
      if (screenNow && screenNow !== screenWas) M.enter(canvas.firstElementChild, { from: 'none' });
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
  function list(container, { items, key, scope = '', opened }, write) {
    M.update(container, { items, key, scope, quiet: !opened || !ready(), from: node => key(node) === 'empty' ? 'none' : 'above' }, write);
  }

  // ---- Something that stays in the page and takes space in it ----
  function appear(node, shown, options = { from: 'none' }) {
    const arrives = shown && node.hidden;
    node.hidden = !shown;
    if (arrives && ready()) M.enter(node, options);
  }

  return { sidebar, groups, sidebarShown, panes, mark, list, appear };
};
