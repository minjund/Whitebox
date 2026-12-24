'use strict';
// What moves in the main workspace, and what is the same thing after a redraw.
// The drawing code calls these around its own writes; everything here is only
// the picture (docs/MOTION.md, rows SIDE, DRAG, WS, DLG, SET, TRASH).
window.WhiteboxWorkspaceMotion = function createWorkspaceMotion({ root, ready }) {
  const M = window.WhiteboxMotion;
  // Restoring at startup draws many times before the workspace is ready: all of it is the first picture.
  const list = (container, name, options, write) => M.update(container, { ...options, scope: name, quiet: options.quiet || !ready() }, write);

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
  function sidebar(container, { quiet = false } = {}, write) {
    const toggles = () => container.querySelectorAll('[data-toggle-project]');
    const before = new Map();
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, turning = chevrons.get(id)?.playState === 'running';
      before.set(id, { open: button.getAttribute('aria-expanded') === 'true',
        turned: turning ? parseFloat(getComputedStyle(button.querySelector('.wb-icon')).rotate) || 0 : 0 });
    }
    chevrons.clear();
    list(container, 'sidebar', { items: ITEMS, key: sidebarKey, from: small, quiet }, write);
    if (quiet || !ready()) return;
    for (const button of toggles()) {
      const id = button.dataset.toggleProject, was = before.get(id), open = button.getAttribute('aria-expanded') === 'true';
      if (!was) continue;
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
    list(section, 'groups', { items: '[data-group-row], .wb-group-menu, .wb-side-heading', key: groupKey }, write);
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

  // ---- Something that stays in the page and takes space in it ----
  function appear(node, shown, options = { from: 'none' }) {
    const arrives = shown && node.hidden;
    node.hidden = !shown;
    if (arrives && ready()) M.enter(node, options);
  }

  return { sidebar, groups, sidebarShown, appear };
};
