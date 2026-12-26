'use strict';
// Motion for markup that is rebuilt with innerHTML, where CSS alone would play
// an entrance again on every refresh. Elements that stay in the page need no
// script: use the tokens and classes of motion.css. Rules: docs/MOTION.md.
//
// The program never waits for any of this. `write` runs at once, a failure here
// leaves the finished page, and no class, attribute or inline style is added,
// so markup comparisons that guard a rebuild stay true.
(() => {
  const FALLBACK = { fast: 120, base: 180, slow: 240, glide: 360, spread: 440 };
  const EASING = { out: 'cubic-bezier(.25, .9, .3, 1)', in: 'cubic-bezier(.4, 0, 1, 1)', move: 'cubic-bezier(.3, 0, .2, 1)', glide: 'cubic-bezier(.35, .1, .4, 1)' };
  const FROM = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0], none: [0, 0] };
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => still?.matches === true;
  const off = () => reduced() || document.hidden;

  // motion.css owns the numbers; the fallback only covers a page without it.
  let shift = null;
  const lengths = {};
  function token(name) { return getComputedStyle(document.documentElement).getPropertyValue(`--motion-${name}`).trim(); }
  function length(name) {
    if (typeof name === 'number') return name;
    if (!lengths[name]) {
      const text = token(name), value = parseFloat(text) * (/\ds$/u.test(text) ? 1000 : 1);
      lengths[name] = value > 0 ? value : FALLBACK[name] || FALLBACK.base;
    }
    return lengths[name];
  }
  function distance() {
    if (shift === null) { const value = parseFloat(token('shift')); shift = value > 0 ? value : 6; }
    return shift;
  }

  // Plays `keyframes` once and ends at the element's own style. Returns the
  // Animation, or null when nothing moves (reduced motion, hidden page).
  // `delay` holds the first keyframe until then; `pseudo` is '::before' or '::after'.
  function play(node, keyframes, { duration = 'base', easing = 'out', delay = 0, pseudo } = {}) {
    if (!node?.animate || off()) return null;
    try { return node.animate(keyframes, { duration: length(duration), easing: EASING[easing] || easing, delay, fill: delay ? 'backwards' : 'none', ...(pseudo && { pseudoElement: pseudo }) }); } catch { return null; }
  }
  function enterFrames(from) {
    const [x, y] = FROM[from] || FROM.above;
    // `translate` adds to the element's own transform instead of replacing it.
    return x || y ? [{ opacity: 0, translate: `${x * distance()}px ${y * distance()}px` }, { opacity: 1, translate: '0px 0px' }] : [{ opacity: 0 }, { opacity: 1 }];
  }
  // One element that has just been added by a real state change.
  function enter(node, { from = 'above', duration = 'base', delay = 0 } = {}) {
    return off() ? null : play(node, enterFrames(from), { duration, easing: 'out', delay });
  }
  // A list or screen the person has just opened: its parts arrive one after the
  // other, 30 ms apart and all of them begun within 120 ms. Returns the Animations.
  function stagger(nodes, { from = 'above', duration = 'base', delay = 0 } = {}) {
    const list = [...nodes].filter(node => node?.getClientRects?.().length), step = Math.min(30, 120 / Math.max(1, list.length - 1));
    return off() ? [] : list.map((node, index) => enter(node, { from, duration, delay: delay + index * step })).filter(Boolean);
  }
  // A count or a short status word whose text is already the new one. `before` is
  // the old text: nothing plays when it is the same or was not known. A number
  // that grew rolls in from below, one that fell from above.
  function value(node, before) {
    const now = node?.textContent.trim(), old = before === undefined || before === null ? '' : String(before).trim();
    if (!old || !now || old === now || off()) return null;
    return enter(node, { from: parseFloat(now) < parseFloat(old) ? 'above' : 'below', duration: 'base' });
  }
  // The height of a section that has just been opened, closed or filled: from
  // `before` (px, 0 when it was not there) to the one it has now. What is below
  // moves along. Never with a terminal inside or beside it, nor where something
  // measures the height.
  function height(node, before, { duration = 'base' } = {}) {
    if (off() || !node?.getClientRects().length) return null;
    const style = getComputedStyle(node), own = name => style[name];
    const inner = own('boxSizing') === 'border-box' ? 0 : ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, name) => sum + parseFloat(own(name)), 0);
    const now = node.offsetHeight;
    if (Math.abs(now - before) < 1) return null;
    const edges = ['paddingTop', 'paddingBottom', 'marginTop', 'marginBottom'], shut = before < 1;
    const frame = (px, flat) => ({ height: `${Math.max(0, px - (flat ? 0 : inner))}px`, minHeight: '0px', overflow: 'clip', ...(shut && Object.fromEntries(edges.map(name => [name, flat ? '0px' : own(name)]))) });
    return play(node, [frame(before, shut), frame(now, false)], { duration, easing: 'move' });
  }

  // ---- A thing that is gone leaves a picture ----
  // The node itself goes at once. Its picture is drawn in a layer over the page,
  // inside a shadow root: no selector, id, text or accessibility tree finds it, no
  // list, scroll area or layout counts it, and nothing on it can be pressed.
  const MOST = 300; // elements in one picture; a bigger thing just goes
  const generated = text => { const quoted = /^"((?:[^"\\]|\\.)*)"/u.exec(text); return quoted ? quoted[1].replace(/\\(.)/gu, '$1') : ''; };
  // The styles that make up a still picture. Copying every computed style costs about 1.6 ms for each element, these 0.1.
  const sides = (name, end = '') => ['top', 'right', 'bottom', 'left'].map(side => `${name}${side}${end}`);
  const LINES = 'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset color opacity display visibility transform transform-origin transform-box translate rotate scale'.split(' ');
  const LOOK = [...LINES, ...sides(''), ...sides('margin-'), ...sides('padding-'), ...['width', 'style', 'color'].flatMap(end => sides('border-', `-${end}`)),
    ...'border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius border-collapse border-spacing outline-width outline-style outline-color outline-offset position z-index float clear box-sizing width height min-width min-height max-width max-height aspect-ratio overflow-x overflow-y flex-direction flex-wrap flex-grow flex-shrink flex-basis order align-items align-self align-content justify-content justify-items justify-self row-gap column-gap grid-template-columns grid-template-rows grid-template-areas grid-auto-flow grid-auto-columns grid-auto-rows grid-column-start grid-column-end grid-row-start grid-row-end background-color background-image background-size background-position-x background-position-y background-repeat background-clip background-origin box-shadow filter mix-blend-mode isolation clip-path mask-image mask-size mask-position mask-repeat object-fit object-position appearance font-family font-size font-weight font-style font-stretch font-kerning font-variant-numeric font-feature-settings font-variation-settings line-height letter-spacing word-spacing text-align text-transform text-indent text-shadow text-overflow text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness text-underline-offset vertical-align white-space white-space-collapse text-wrap-mode word-break overflow-wrap tab-size direction writing-mode list-style-type list-style-position table-layout -webkit-line-clamp -webkit-box-orient -webkit-text-fill-color -webkit-font-smoothing color-scheme scrollbar-color scrollbar-width'.split(' ')];
  let plain = null; // LOOK of an element without any style, null where that says nothing (a line of no style has no width)
  function lookOf(item, pseudo) {
    const style = getComputedStyle(item, pseudo);
    // Inside a drawing the attributes give the shape: only colours and lines are copied.
    if (item.ownerSVGElement && !pseudo) return LINES.map(name => `${name}:${style.getPropertyValue(name)}`).join(';');
    let text = 'all:initial';
    LOOK.forEach((name, index) => { const own = style.getPropertyValue(name); if (own && own !== plain[index]) text += `;${name}:${own}`; });
    return text;
  }
  function learnPlain() {
    if (plain) return;
    const bare = document.createElement('div'); bare.style.cssText = 'all:initial;position:fixed;visibility:hidden';
    document.body.append(bare);
    const style = getComputedStyle(bare); plain = LOOK.map(name => (['position', 'visibility', 'display', 'width', 'height'].includes(name) || /^(?:top|right|bottom|left)$|origin|-width$/u.test(name) ? null : style.getPropertyValue(name)));
    bare.remove();
  }
  function copyOf(node, rect) {
    const from = [node, ...node.querySelectorAll('*')];
    // Never a terminal: its canvas is large, and what it shows is not for a picture.
    if (from.length > MOST || from.some(item => ['CANVAS', 'VIDEO', 'IFRAME'].includes(item.tagName))) return null;
    learnPlain();
    const copy = node.cloneNode(true), to = [copy, ...copy.querySelectorAll('*')];
    const looks = from.map(item => {
      const extra = ['::before', '::after'].map(name => { const style = getComputedStyle(item, name); return style.content === 'none' || style.content === 'normal' ? null : { css: lookOf(item, name), text: generated(style.content) }; });
      return { css: lookOf(item), extra };
    });
    const STILL = ';animation:none;transition:none;pointer-events:none;view-transition-name:none';
    to.forEach((item, index) => {
      const old = from[index], { css, extra } = looks[index];
      if (['SCRIPT', 'STYLE', 'LINK'].includes(old.tagName)) { item.remove(); return; }
      if (old.tagName === 'IMG') { // its source may be gone in a moment
        const still = document.createElement('canvas'); still.width = Math.max(1, old.offsetWidth * devicePixelRatio); still.height = Math.max(1, old.offsetHeight * devicePixelRatio);
        try { still.getContext('2d').drawImage(old, 0, 0, still.width, still.height); } catch { /* not loaded: an empty box */ }
        still.style.cssText = css + STILL; if (item === copy) to[0] = still; else item.replaceWith(still);
        return;
      }
      item.style.cssText = css + STILL;
      if ('value' in old && 'value' in item && ['INPUT', 'TEXTAREA', 'SELECT'].includes(old.tagName)) { try { item.value = old.value; } catch { /* a file field */ } }
      extra.forEach((part, last) => { if (part) { const span = document.createElement('span'); span.textContent = part.text; span.style.cssText = part.css + STILL; if (last) item.append(span); else item.prepend(span); } });
    });
    let opacity = 1;
    for (let up = node.parentElement; up; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
    const box = to[0];
    box.style.cssText += `;position:absolute;left:${rect.left}px;top:${rect.top}px;right:auto;bottom:auto;margin:0;transform:none;translate:none;scale:none;opacity:${opacity * Number(getComputedStyle(node).opacity)}`;
    return box;
  }
  // The part of the window in which something inside `node` can be seen.
  function view(node) {
    const box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let up = node; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const rect = up.getBoundingClientRect();
      box.left = Math.max(box.left, rect.left); box.top = Math.max(box.top, rect.top); box.right = Math.min(box.right, rect.right); box.bottom = Math.min(box.bottom, rect.bottom);
    }
    return box;
  }
  // Leaving twice from one place in a moment (a section pressed open and shut
  // quickly) shows the newest picture only: two would lie on each other.
  const shownPictures = new Map(); // layer -> places of its parts
  function fade(parts, place, { to = 'none', duration = 'fast', easing = 'out', frames = null }, over = null) {
    const seen = view(place), copies = [], spots = new Set();
    for (const { node, rect } of parts) {
      const x = (Math.max(rect.left, seen.left) + Math.min(rect.right, seen.right)) / 2, y = (Math.max(rect.top, seen.top) + Math.min(rect.bottom, seen.bottom)) / 2;
      if (x <= seen.left || x >= seen.right || y <= seen.top || y >= seen.bottom || !rect.width || !rect.height) continue;
      const hit = document.elementFromPoint(x, y); // under a dialog or menu it was not to be seen
      if (hit && !hit.contains(over || node) && !(over || node).contains(hit)) continue;
      const copy = copyOf(node, rect);
      if (copy) { copies.push(copy); spots.add(`${Math.round(rect.left)} ${Math.round(rect.top)}`); }
    }
    if (!copies.length) return null;
    for (const [old, places] of shownPictures) if ([...places].every(spot => spots.has(spot))) { old.remove(); shownPictures.delete(old); }
    const layer = document.createElement('div'), [x, y] = FROM[to] || FROM.none;
    layer.setAttribute('aria-hidden', 'true'); layer.inert = true;
    layer.style.cssText = `position:fixed;inset:0;width:auto;height:auto;max-width:none;max-height:none;margin:0;border:0;padding:0;background:none;overflow:visible;pointer-events:none;z-index:2147483647;clip-path:inset(${seen.top}px ${innerWidth - seen.right}px ${innerHeight - seen.bottom}px ${seen.left}px)`;
    layer.attachShadow({ mode: 'open' }).append(...copies);
    document.body.append(layer);
    if (layer.showPopover) { layer.popover = 'manual'; layer.showPopover(); } // over an open dialog too
    const animation = frames ? copies.map(copy => play(copy, frames, { duration, easing }))[0]
      : play(layer, [{ opacity: 1, translate: '0px 0px' }, { opacity: 0, translate: `${x * distance()}px ${y * distance()}px` }], { duration, easing });
    if (animation) { shownPictures.set(layer, spots); const gone = () => { layer.remove(); shownPictures.delete(layer); }; animation.finished.then(gone, gone); } else layer.remove();
    return animation;
  }
  // Call it just before the node (or several from one place) is hidden, removed or
  // written again without it. Returns the Animation of the picture, or null.
  //   to      where it goes while it fades: above, below, left, right, none
  //   frames  keyframes for the picture itself, instead of fading
  function leave(nodes, options = {}) {
    if (off()) return null;
    try {
      const list = (nodes?.nodeType ? [nodes] : [...nodes || []]).filter(node => node?.isConnected && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
      return list.length ? fade(list.map(node => ({ node, rect: node.getBoundingClientRect() })), list[0].parentElement, options) : null;
    } catch { return null; }
  }

  // ---- The mark of the selected one travels ----
  // The selected item draws its highlight with `::before` (or `pseudo`), placed
  // with `position: absolute` under the text; see docs/MOTION.md. `write` selects
  // another one, by a class or by writing the list again, and the highlight comes
  // from the old place. Nothing plays when `scope` (which list this is) changed.
  // Returns the Animation, or null.
  const marks = new WeakMap(); // container -> scope
  function markAt(container, selected, pseudo) {
    const node = container.querySelector(selected);
    if (!node?.getClientRects().length) return null;
    const box = container.getBoundingClientRect(), rect = node.getBoundingClientRect(), style = getComputedStyle(node, pseudo), side = name => parseFloat(style[name]) || 0;
    const x = container.scrollLeft - box.left, y = container.scrollTop - box.top;
    return { node, rest: [rect.top + y, rect.right + x, rect.bottom + y, rect.left + x], left: rect.left + x + side('left'), top: rect.top + y + side('top'), right: rect.right + x - side('right'), bottom: rect.bottom + y - side('bottom') };
  }
  function travel(container, { selected, scope = '', pseudo = '::before', quiet = false }, write) {
    let was = null;
    try { if (!off() && !quiet && marks.get(container) === scope) was = markAt(container, selected, pseudo); } catch { was = null; }
    write();
    marks.set(container, scope);
    let animation = null;
    try {
      const now = was && markAt(container, selected, pseudo);
      if (now) {
        for (const old of now.node.getAnimations({ subtree: true })) if (old.effect.pseudoElement === pseudo && old.id === 'travel') old.cancel();
        const end = markAt(container, selected, pseudo), [top, right, bottom, left] = end.rest;
        const px = (...sides) => ({ inset: sides.map(side => `${side}px`).join(' ') });
        const first = [was.top - top, right - was.right, bottom - was.bottom, was.left - left], last = [end.top - top, right - end.right, bottom - end.bottom, end.left - left];
        if (first.some((side, index) => Math.abs(side - last[index]) >= 1)) animation = play(end.node, [px(...first), px(...last)], { duration: 'base', easing: 'move', pseudo });
        if (animation) animation.id = 'travel';
      }
    } catch { /* the page is already right */ }
    return animation;
  }

  // ---- A list that is written again ----
  const states = new WeakMap(); // container -> { scope, moving: Map<key, { animation, enter, node }> }
  function shown(container, items, key) {
    const found = new Map();
    for (const node of container.querySelectorAll(items)) {
      const id = key(node);
      // Something in a collapsed section is not on the page yet: opening it is its arrival.
      if (id && !found.has(id) && node.getClientRects().length) found.set(id, node);
    }
    return found;
  }
  function places(container, nodes) {
    const box = container.getBoundingClientRect(), result = new Map();
    for (const [id, node] of nodes) {
      const rect = node.getBoundingClientRect();
      // Pressed, an item sinks around its middle (`scale`): that is not another place.
      const sunk = axis => (node[`offset${axis}`] > 0 ? (node[`offset${axis}`] - rect[axis.toLowerCase()]) / 2 : 0);
      result.set(id, { x: rect.left - sunk('Width') - box.left + container.scrollLeft, y: rect.top - sunk('Height') - box.top + container.scrollTop, rect });
    }
    return result;
  }
  // Runs `write` (which rebuilds `container`) and shows what changed: an item
  // whose key was not there arrives, one that changed place slides there, and
  // one that is gone is gone at once (with `leave` a picture of it fades out).
  // Nothing plays when the keys are the same.
  //   items  selector of the items, any depth
  //   key    node => identity that survives a rebuild
  //   scope  which list this is (a conversation id, a filter). Another scope, and
  //          the first call, is another picture, not a change: nothing plays
  //   from   where a new item comes from: above, below, left, right, none,
  //          or node => one of these
  //   move   false: items that changed place jump
  //   leave  true, or node => boolean: what is gone leaves a fading picture
  //   values selector of counts and short status words in the items: one whose
  //          text is another one than before changes visibly
  //   quiet  true: this change is not to be shown (typing in a search field, a drag)
  function update(container, { items, key, scope = '', from = 'above', move = true, leave: leaving = false, values = '', quiet = false } = {}, write) {
    let before = null, was = null, state = null, texts = null;
    const parents = new Map();
    try {
      state = states.get(container);
      if (state && state.scope === scope && !quiet && !off()) {
        before = shown(container, items, key);
        if (before.size <= 400) was = places(container, before);
        if (was && values) texts = words(before, values);
        if (was && leaving) for (const node of before.values()) for (let up = node; up !== container && !parents.has(up); up = up.parentElement) parents.set(up, up.parentElement);
      }
    } catch { was = null; }
    const result = write();
    try { settle(container, { items, key, scope, from, move }, state, before, was); } catch { /* the page is already right */ }
    try { if (was && (texts || leaving)) differences(container, { items, key, values, leaving }, before, was, texts, parents); } catch { /* the page is already right */ }
    return result;
  }
  // Texts of the counts by item and place in it. A count inside a nested item belongs to that item.
  function words(nodes, values) {
    const known = new Set(nodes.values()), found = new Map();
    for (const [id, node] of nodes) {
      const own = [...node.querySelectorAll(values)].filter(item => { for (let up = item; up !== node; up = up.parentElement) if (known.has(up)) return false; return true; });
      own.forEach((item, index) => found.set(`${id}\n${index}`, { item, text: item.textContent }));
    }
    return found;
  }
  function differences(container, { items, key, values, leaving }, before, was, texts, parents) {
    const after = shown(container, items, key);
    if (texts) for (const [id, { item }] of words(after, values)) value(item, texts.get(id)?.text);
    if (!parents.size || !container.getClientRects().length) return;
    const gone = [...before].filter(([id]) => !after.has(id)), left = new Set(gone.map(([, node]) => node));
    const parts = [];
    for (const [id, node] of gone) {
      let inside = false;
      for (let up = parents.get(node); up && up !== container; up = parents.get(up)) inside ||= left.has(up);
      if (inside || parts.length >= 12 || typeof leaving === 'function' && !leaving(node)) continue;
      // Its look depends on where it stood: put back for a moment, out of the flow, and taken away again.
      let top = node; while (top.parentNode?.nodeType === 1) top = top.parentNode;
      const place = parents.get(top);
      if (node.isConnected || !place?.isConnected) continue;
      const rect = was.get(id).rect;
      parts.push({ node, rect, top, place });
    }
    if (!parts.length) return;
    try {
      for (const { node, rect, top, place } of parts) {
        const size = top === node ? rect : { width: place.clientWidth };
        top.style.cssText += `;position:absolute;box-sizing:border-box;width:${size.width}px;${size.height ? `height:${size.height}px` : ''}`;
        place.append(top);
      }
      fade(parts, container, {}, container);
    } finally { for (const { top } of parts) top.remove(); }
  }
  function settle(container, options, state, before, was) {
    const { items, key, scope, from, move } = options;
    const moving = new Map();
    states.set(container, { scope, moving });
    keepBeat(container);
    if (!was) { for (const entry of state?.moving.values() || []) entry.animation.cancel(); return; }
    const after = shown(container, items, key);
    const running = new Map([...state.moving].filter(([id, entry]) => entry.animation.playState === 'running' && after.has(id)));
    const order = [...after.keys()], old = [...before.keys()];
    if (!running.size && order.length === old.length && order.every((id, index) => id === old[index])) return;
    // An interrupted change goes on from where the eye last saw it.
    const progress = new Map([...running].map(([id, entry]) => [id, entry.animation.currentTime]));
    for (const entry of state.moving.values()) entry.animation.cancel();
    const now = places(container, after), carried = new Map(), nodes = new Set(after.values()), byNode = new Map([...after].map(([id, node]) => [node, id]));
    const parentOf = node => { for (let up = node.parentElement; up && up !== container; up = up.parentElement) if (nodes.has(up)) return byNode.get(up); return ''; };
    const NONE = { x: 0, y: 0 };
    for (const [id, node] of after) {
      const parent = parentOf(node), outer = parent ? carried.get(parent) : NONE;
      let animation = null, arriving = false;
      if (outer === null) { carried.set(id, null); continue; } // it arrives inside its parent
      if (!before.has(id) || running.get(id)?.enter) {
        arriving = true;
        animation = enter(node, { from: typeof from === 'function' ? from(node) : from });
        if (animation && progress.get(id) > 0) animation.currentTime = progress.get(id);
        carried.set(id, null);
      } else {
        const own = { x: was.get(id).x - now.get(id).x, y: was.get(id).y - now.get(id).y };
        carried.set(id, move ? own : NONE);
        const x = own.x - outer.x, y = own.y - outer.y;
        if (move && Math.abs(x) + Math.abs(y) >= 1) animation = play(node, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: 'slow', easing: 'move' });
      }
      if (animation) moving.set(id, { animation, enter: arriving });
    }
  }
  // Spinners and pulses in rebuilt markup would jump back to their first frame
  // on every rebuild. Counting them from the page's own clock keeps the beat.
  function keepBeat(container) {
    if (!container?.getAnimations || off()) return;
    // Read them all before setting any: each read after a change makes the page work out its styles again.
    const repeating = container.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations === Infinity);
    for (const animation of repeating) animation.startTime = 0;
  }

  // For logs whose rows are drawn elsewhere: tells which keys have just arrived
  // at the end. The first call of a scope is its past, and rows put before
  // known ones (older history) have not arrived now: both give [].
  function arrivals() {
    const known = new Map();
    return (scope, keys) => {
      const old = known.get(scope);
      known.set(scope, new Set(keys));
      if (!old) return [];
      if (!old.size) return [...keys];
      const last = keys.findLastIndex(id => old.has(id));
      return last < 0 ? [] : keys.slice(last + 1);
    };
  }

  // <details> inside `root`: the opened content fades in when the person opens
  // it, not when a rebuild writes it open.
  //   grow  selector of the parts where a section may also open and close its
  //         height and leave a picture: no terminal there, nothing measures it
  function details(root, { grow = '' } = {}) {
    root.addEventListener('click', event => {
      const box = event.target.closest?.('summary')?.parentElement;
      if (!box?.matches('details')) return;
      const grows = Boolean(grow && box.closest(grow)), was = box.open;
      if (was && !grows) return;
      const before = grows ? box.offsetHeight : 0, inside = () => [...box.children].filter(child => !child.matches('summary'));
      // The browser closes it after this event; a click that is prevented leaves nothing to see but a short fade.
      if (was && !event.defaultPrevented) leave(inside());
      requestAnimationFrame(() => {
        if (box.open === was) return;
        if (!was) inside().forEach(child => enter(child));
        if (grows) height(box, before);
      });
    });
  }

  // ---- The whole page changes between two looks ----
  // Runs `change`, which gives the page its look of now, and lets that look
  // spread from a point as a growing circle. It runs at once when nothing may
  // move, otherwise at the next frame, as soon as the browser has its picture of
  // the old look. Everything that is not the look belongs before this call.
  //
  // The picture lies on top with a hole in it, and the page under it is the real
  // one (`view-transition-name: none`): it goes on working and takes clicks,
  // typing and Escape, an open dialog included.
  //
  // Called again while the circle grows (the person changed their mind), the
  // circle turns round, and `change` runs when it has closed: the picture shows
  // the look that is wanted, the page under it does not yet. So `change` must use
  // the latest choice and may run more than once.
  //   from  { x, y } in the window, or () => one, read when the circle starts.
  //         Without it: the middle of the window
  let spreading = null; // { back, hole, change }
  function spread(change, { from } = {}) {
    const root = document.documentElement;
    if (!off() && spreading && spreading.hole?.playState !== 'finished') {
      spreading.back = !spreading.back; spreading.change = change;
      spreading.hole?.updatePlaybackRate(spreading.back ? -1 : 1);
      return spreading.transition;
    }
    if (off() || !document.startViewTransition) { spreading?.transition.skipTransition(); change(); return null; }
    const own = { back: false, change, hole: null, painted: false };
    const paint = () => { if (own.painted === own.back) { own.painted = !own.back; own.change(); } };
    delete root.dataset.motionSpread; // the page itself is in the picture that is taken now
    try { own.transition = document.startViewTransition(() => { root.dataset.motionSpread = ''; paint(); }); } catch { change(); return null; }
    spreading = own;
    // The look never depends on a frame that does not come (a hidden or covered window):
    // after four quarters of a second in a row without one it changes without the circle.
    // A page that is only busy (much output) still draws, or its timer comes late once: it
    // keeps the circle, and has twice that time.
    let empty = 0, waited = 0, late = 0, drawn = 0;
    const now = () => { if (own.hole) return; paint(); own.transition.skipTransition(); };
    const saw = () => { empty = 0; drawn = requestAnimationFrame(saw); };
    const waiting = () => { if (own.hole) return; if (++empty > 3 || ++waited > 7) now(); else late = setTimeout(waiting, 250); };
    late = setTimeout(waiting, 250); drawn = requestAnimationFrame(saw);
    document.addEventListener('visibilitychange', now);
    const end = () => {
      clearTimeout(late); cancelAnimationFrame(drawn); document.removeEventListener('visibilitychange', now);
      paint();
      own.hole?.cancel(); // it holds its last frame, and would be kept for ever
      if (spreading === own) { spreading = null; delete root.dataset.motionSpread; }
    };
    own.transition.updateCallbackDone.catch(error => reportError(error));
    own.transition.ready.then(() => {
      if (own.back) { paint(); own.transition.skipTransition(); return; }
      const { x, y } = (typeof from === 'function' ? from() : from) || { x: innerWidth / 2, y: innerHeight / 2 };
      const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 1;
      const hole = r => `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0ZM${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z")`;
      own.hole = root.animate({ clipPath: [hole(0.01), hole(reach)] }, { duration: length('spread'), easing: EASING.move, fill: 'both', pseudoElement: '::view-transition-old(root)' });
      // The page is right before the picture goes.
      own.hole.finished.then(() => { paint(); own.transition.skipTransition(); }, () => {});
    }).catch(() => own.transition.skipTransition()); // skipped: the page is already right
    own.transition.finished.then(end, end);
    return own.transition;
  }

  window.WhiteboxMotion = Object.freeze({ reduced, play, enter, stagger, value, height, leave, travel, update, arrivals, details, keepBeat, spread });
})();
