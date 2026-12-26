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
  // The sidebar hides, or comes back: it and everything beside it slide as one
  // piece, edge to edge. The columns take their final size at once (a terminal is
  // fitted once), and each part comes from where the eye last saw it, so a second
  // press halfway turns the same way back. The hidden sidebar is out of reach at
  // once (CSS); only its picture, the element itself, is drawn until it is outside.
  // `write` changes the class. `wide`: "넓게 보기" where other panes go; the one that stays grows with the next panes().
  // A long way for a large part of the window: longer and more even than any other motion, or it looks like a jump.
  const GLIDE = { duration: 'glide', easing: 'glide' };
  const EDGE = 12; // px of a pane's right border and its corners
  // The browser may draw a clip a frame or two behind the place of what it cuts. So much more
  // of a right side lies under its pane, or a gap would open between them.
  const BEHIND = 48;
  const px = (x, more) => ({ translate: `${x}px 0px`, ...more });
  let slide = [], sides = null; // Animations; the element that holds the right sides
  const rights = new Map(); // pane -> its right side while it slides: { edge, held, from }
  let widening = null; // the pane that stays, and where it was, until it is drawn
  function settle() {
    for (const animation of slide) animation.finish();
    for (const { held } of rights.values()) held?.cancel();
    slide = [];
  }
  window.addEventListener('resize', settle);
  const box = node => node.getBoundingClientRect();
  const middle = node => box(node).left + box(node).width / 2;
  const contentLeft = canvas => Math.min(...[...canvas.querySelectorAll('h2, p, button, textarea, .wb-chat-bubble')].filter(node => node.getClientRects().length).map(node => box(node).left));
  const centred = canvas => [...canvas.querySelectorAll('.wb-start-body > *, .wb-empty > *, .wb-first-run-body > *')].filter(node => node.getClientRects().length);
  const paneButtons = pane => [...pane.querySelectorAll(':scope > header > :is(button, .wb-pane-state)')];
  function sidebarMoves({ wide = false } = {}, write) {
    const side = root.querySelector('.wb-sidebar'), crumbs = root.querySelector('.wb-breadcrumbs'), canvas = root.querySelector('#wbCanvas');
    const shown = () => !root.classList.contains('sidebar-hidden') && !root.classList.contains('terminal-expanded');
    // A composition stays where it is: nothing slides under it.
    const was = shown(), still = !ready() || composing || M.reduced() || document.hidden;
    const panes = wide || still ? [] : [...canvas.querySelectorAll('.wb-pane')], dividers = panes.length ? [...canvas.querySelectorAll('.wb-divider')] : [];
    // A picture of buttons without a right side to go with: the real ones are back before anything is measured.
    if (!still) for (const [pane, { edge, held }] of rights) if (!edge) { held?.cancel(); rights.delete(pane); for (const button of paneButtons(pane)) for (const animation of button.getAnimations()) if (slide.includes(animation)) animation.cancel(); }
    // A pane that is just coming in only fades from here on: it comes with the sidebar, not on a way of its own.
    for (const pane of panes) if (arriving(pane)) sliding.get(pane.dataset.terminalId).animation.effect.setKeyframes([{ opacity: 0 }, { opacity: 1 }]);
    const grows = wide && was && !still ? canvas.querySelector('.wb-pane.is-selected') : null, grown = grows && paneSeen(grows);
    const seen = still ? null : { side: box(side), crumbs: box(crumbs).left, content: contentLeft(canvas), centred: new Map(centred(canvas).map(node => [node, { at: middle(node), width: box(node).width }])), dividers: dividers.map(middle), panes: panes.map(paneSeen) };
    const picture = (pane, { held }) => (held ? null : M.leave(paneButtons(pane), { ...GLIDE, frames: [px(0), px(0)] }));
    const pictures = panes.map((pane, index) => picture(pane, seen.panes[index])), taken = grown && picture(grows, grown);
    write();
    const now = shown();
    if (now === was) { for (const item of [...pictures, taken]) item?.cancel(); return; }
    for (const animation of slide) animation.cancel();
    if (!panes.length) for (const { held } of rights.values()) if (held !== grown?.held?.held) held?.cancel();
    slide = []; rights.clear(); sides?.remove(); sides = null;
    if (still) return;
    const keep = animation => { if (animation) slide.push(animation); return animation; };
    const move = (node, from) => Math.abs(from) >= 1 && node.getClientRects().length ? keep(M.play(node, [px(from), px(0)], GLIDE)) : null;
    const width = now ? side.offsetWidth : seen.side.width, edge = seen.side.width ? seen.side.right : 0;
    // Over everything beside it: what stands in the middle goes half as far, and the
    // background it stands on would cover the sidebar (a chat in a pane has z-index 2).
    const drawn = { zIndex: 3, ...(now ? {} : { display: 'flex', width: `${width}px` }) };
    keep(M.play(side, [px(edge - width, drawn), px(now ? 0 : -width, drawn)], GLIDE));
    const from = edge - (now ? width : 0), along = seen.crumbs - box(crumbs).left, back = root.querySelector('.wb-sidebar-show');
    move(crumbs, along);
    // The way back is pressed where it stands; it comes up as the sidebar leaves that place.
    if (!now && back.getClientRects().length) keep(M.play(back, [{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }], GLIDE));
    const open = node => keep(M.play(node, [{ overflow: 'visible' }, { overflow: 'visible' }], GLIDE));
    open(root.querySelector('.wb-status'));
    for (const node of root.querySelectorAll('#wbTabs, #wbError, #wbCollaborationStatus, .wb-status > :not(.wb-status-keys)')) move(node, from);
    // Without panes the canvas holds something in its middle, which moves half as far.
    // In a small window the message box takes another width: the canvas goes with its
    // left side then, and what stands above and below it keeps to its own middle.
    if (!panes.length) {
      const by = wide ? from : seen.content - contentLeft(canvas), rest = [];
      if (!wide) for (const node of centred(canvas)) {
        const old = seen.centred.get(node);
        if (old && (node.matches('h2, p') || Math.abs(old.width - box(node).width) < 1)) rest.push([node, old.at - middle(node) - by]);
      }
      move(canvas, by);
      for (const [node, more] of rest) move(node, more);
      if (grown) widening = { ...grown, node: grows, by, held: grown.held?.held || taken, from: grown.held?.from ?? grown.right };
      return;
    }
    [canvas, ...canvas.querySelectorAll('.wb-split')].forEach(open);
    dividers.forEach((node, index) => move(node, seen.dividers[index] - middle(node)));
    rightSides(canvas, panes, seen.panes, pictures, keep);
  }
  const arriving = pane => { const item = sliding.get(pane.dataset.terminalId); return Boolean(item?.enter && item.animation.playState === 'running'); };
  // What the eye sees of a pane that may be sliding.
  function paneSeen(pane) {
    const { left, right, width, top, bottom } = box(pane), running = rights.get(pane)?.edge?.isConnected && rights.get(pane);
    return { left, width, top, bottom, right: running ? box(running.edge).right : right, held: running?.held?.playState === 'running' ? running : null };
  }
  // The picture of buttons goes from where they were seen to their place, and the real ones wait for it.
  function buttonsGo(pane, held, start, end) {
    const copies = held.effect.target.parentNode;
    copies.host.style.clipPath = 'none';
    for (const copy of copies.children) for (const animation of copy.getAnimations()) { animation.effect.setKeyframes([start, end].map(([x, y]) => ({ translate: `${x}px ${y}px` }))); animation.currentTime = 0; }
    for (const button of paneButtons(pane)) slide.push(M.play(button, [{ opacity: 0 }, { opacity: 0 }], GLIDE));
    return copies.host;
  }
  // A pane goes with its left side. Its right side has a way of its own (none at
  // the end of the window), so it is cut off the pane and drawn under it, and its
  // buttons are a picture until the real ones are there.
  function under(canvas) {
    const layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true'); layer.inert = true;
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    canvas.before(layer); sides = layer;
    return layer;
  }
  // The right end of a pane at `place`, without what is written in it.
  function rightSide(pane, place, width) {
    const own = getComputedStyle(pane), header = pane.querySelector(':scope > header'), head = getComputedStyle(header), outer = box(root);
    const body = [...pane.querySelectorAll(':scope > .wb-chat:not([hidden]), :scope > .wb-terminal-mount')].map(node => getComputedStyle(node)).find(style => style.display !== 'none' && style.backgroundColor !== 'rgba(0, 0, 0, 0)') || own;
    const edge = document.createElement('div'), top = document.createElement('div');
    edge.style.cssText = `position:absolute;box-sizing:border-box;overflow:hidden;left:${place.right - outer.left - width}px;top:${place.top - outer.top}px;width:${width}px;height:${place.height}px;background:${body.backgroundColor};border:${own.borderTopWidth} solid ${own.borderRightColor};border-left:0;border-radius:0 ${own.borderTopRightRadius} ${own.borderBottomRightRadius} 0`;
    top.style.cssText = `box-sizing:border-box;height:${header.offsetHeight}px;background:${head.backgroundColor};border-bottom:${head.borderBottomWidth} solid ${head.borderBottomColor}`;
    edge.append(top);
    return edge;
  }
  function rightSides(canvas, panes, was, pictures, keep) {
    const cut = right => ({ clipPath: `inset(0px ${right}px 0px 0px)` });
    const places = panes.map(box), last = Math.max(...places.map(place => place.right));
    // Nothing goes over the end: turned back out of "넓게 보기", the canvas was still on its way.
    const seen = was.map(old => ({ ...old, right: Math.min(old.right, last), from: old.held?.from ?? old.right })), layer = under(canvas);
    panes.forEach((pane, index) => {
      const old = seen[index], place = places[index], left = old.left - place.left, right = old.right - place.right, gap = Math.max(0, right - left);
      const width = Math.min(gap + 2 * EDGE + BEHIND, old.right - old.left, place.width + gap), edge = rightSide(pane, place, width);
      layer.append(edge);
      const held = old.held?.held || pictures[index], first = old.from;
      rights.set(pane, { edge, held, from: first });
      keep(M.play(pane, [px(left, cut(Math.max(0, left - right) + EDGE)), px(0, cut(EDGE))], GLIDE));
      // The picture was taken at `first`, before the first press; turned back, it goes on from where it is.
      const host = held && buttonsGo(pane, held, [old.right - first, 0], [place.right - first, 0]);
      // A pane that comes in meanwhile ("넓게 보기" is over) comes in with all its parts.
      // Half transparent, two parts must not lie on each other: the right side shows only what is cut off the pane.
      if (arriving(pane)) {
        const left = more => ({ clipPath: `inset(0px 0px 0px ${width - EDGE - 1 - more}px)` });
        keep(M.play(edge, [left(gap), left(0)], GLIDE));
        for (const part of [edge, host]) if (part) keep(M.enter(part, { from: 'none' }));
        for (const copy of host?.shadowRoot.children || []) copy.style.opacity = '1'; // taken when the pane was still to come
      }
    });
    panes.forEach((pane, index) => keep(M.play(rights.get(pane).edge, [px(seen[index].right - places[index].right), px(0)], GLIDE)));
    slide.at(-1).finished.then(() => layer.remove(), () => layer.remove());
  }

  // ---- Terminals on the canvas ----
  // Every render takes all panes out and puts them back, so M.update does not
  // fit: a pane that keeps its place keeps its motion, one that changes place
  // slides at its final size, and one that changes size is simply there
  // (a terminal is drawn once, at the size it ends up with).
  const sliding = new Map(); // terminal id -> { node, animation, enter }
  let onCanvas = new Set(), screenWas = '', composing = false;
  for (const type of ['compositionstart', 'compositionupdate']) root.addEventListener(type, () => { composing = true; settle(); for (const [id, item] of sliding) if (item.grow) stop(id); }, true);
  root.addEventListener('compositionend', () => { composing = false; }, true);
  // Places count from the canvas's own corner: with the sidebar the whole canvas moves (SIDE-21), and that is no change of a pane.
  // `wider`: where a pane was before the sidebar left and the canvas got its room.
  function panePlaces(canvas, wider) {
    const result = new Map(), at = canvas.getBoundingClientRect();
    for (const node of canvas.querySelectorAll('.wb-pane')) {
      const id = node.dataset.terminalId, rect = node.getBoundingClientRect();
      if (!rect.width) continue;
      const running = sliding.get(id)?.animation.playState === 'running';
      const [dx = 0, dy = 0] = running ? (getComputedStyle(node).translate.match(/-?[\d.]+/gu) || []).map(Number) : [];
      result.set(id, { node, dx, dy, x: rect.left - at.left - dx, y: rect.top - at.top - dy, w: rect.width, h: rect.height, seen: seen(node, running && sliding.get(id).grow, { x: rect.left - at.left, y: rect.top - at.top, w: rect.width, h: rect.height }) });
    }
    if (wider) {
      const full = { x: wider.left - at.left, y: wider.top - at.top, w: wider.right - wider.left, h: wider.bottom - wider.top };
      result.set(wider.node.dataset.terminalId, { node: wider.node, dx: 0, dy: 0, ...full, seen: seen(wider.node, false, full) });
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
    const drawn = { zIndex: 1, backgroundColor: 'transparent' }, over = M.play(log, [drawn, drawn], STEP), going = M.play(log, way(sent.bubble.right - bubble.right, sent.bubble.top - bubble.top), STEP);
    // Of two animations begun together one can end a frame earlier, so this one lasts until the other has ended.
    over?.effect.updateTiming({ iterations: Infinity });
    const arrived = () => over?.cancel();
    if (going) going.finished.then(arrived, arrived); else arrived();
    calmly([over, going, M.play(form, way(sent.box.left + sent.box.width / 2 - box.left - box.width / 2, sent.box.top - box.top), STEP),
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
    const wider = widening, step = wider ? GLIDE : STEP; widening = null; // with the sidebar, or on its own
    if (quiet) wider?.held?.cancel();
    const before = quiet ? null : panePlaces(canvas, wider), known = onCanvas, sent = quiet ? null : sentFrom(canvas);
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
        if (near(was.w, now.w) && near(was.h, now.h)) play.push([id, now.node, false, () => M.play(now.node, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], step)]);
        else { const frames = growth(was, now); if (frames) play.push([id, now.node, false, () => M.play(now.node, frames, step), true]); }
      }
      for (const [id, node, enter, start, grow] of play) {
        const animation = start();
        if (animation) sliding.set(id, { node, animation, enter, grow });
        // The splits cut off what is outside them; not while a pane passes from one to another.
        if (animation && !enter && !grow) for (let split = node.parentElement; split && split !== canvas; split = split.parentElement) M.play(split, [{ overflow: 'visible' }, { overflow: 'visible' }], step);
      }
      const place = wider?.held && after.get(wider.node.dataset.terminalId);
      if (place) {
        const at = canvas.getBoundingClientRect();
        const end = { right: at.left - wider.by + place.x + place.w, top: at.top + place.y, height: place.h };
        buttonsGo(wider.node, wider.held, [wider.right - wider.from, 0], [end.right - wider.from, end.top - wider.top]);
        rights.set(wider.node, { edge: null, held: wider.held });
        // It was at the end of the window, and stays there: with the clip behind the canvas the end would go back for
        // a moment, so its right side is drawn under it here too, and the pane is cut off just before its border.
        const grown = sliding.get(wider.node.dataset.terminalId);
        if (grown?.grow && Math.abs(wider.right - end.right) < 1 && Math.abs(wider.top - end.top) < 1 && Math.abs(wider.bottom - end.top - end.height) < 1 && slide.length) {
          const layer = under(canvas), gone = () => layer.remove();
          layer.append(rightSide(wider.node, end, Math.min(BEHIND, wider.right - wider.left)));
          grown.animation.effect.setKeyframes(grown.animation.effect.getKeyframes().map(({ clipPath }) => {
            const [top, right = top, bottom = top, left = right] = clipPath.match(/-?[\d.]+(?=px)/gu).map(Number);
            return { clipPath: `inset(${top}px ${right + EDGE}px ${bottom}px ${left}px)` };
          }));
          slide.at(-1).finished.then(gone, gone);
        }
      } else wider?.held?.cancel();
      // An empty or waiting screen comes in once, not with every render.
      if (screenNow && screenNow !== screenWas) M.stagger((canvas.querySelector(':scope > .wb-chat-start > .wb-start-body') || canvas.firstElementChild)?.children || [], { from: 'none' });
    }
    screenWas = screenNow;
    for (const mark of canvas.querySelectorAll('.wb-creating, .wb-pane > header .wb-pane-state[data-state=working]')) M.keepBeat(mark);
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

  return { sidebar, groups, sidebarMoves, panes, mark, list, appear, selection, text, here, status, opened, section };
};
