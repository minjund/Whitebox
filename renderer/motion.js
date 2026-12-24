'use strict';
// Motion for markup that is rebuilt with innerHTML, where CSS alone would play
// an entrance again on every refresh. Elements that stay in the page need no
// script: use the tokens and classes of motion.css. Rules: docs/MOTION.md.
//
// The program never waits for any of this. `write` runs at once, a failure here
// leaves the finished page, and no class, attribute or inline style is added,
// so markup comparisons that guard a rebuild stay true.
(() => {
  const FALLBACK = { fast: 120, base: 180, slow: 240 };
  const EASING = { out: 'cubic-bezier(.25, .9, .3, 1)', in: 'cubic-bezier(.4, 0, 1, 1)', move: 'cubic-bezier(.3, 0, .2, 1)' };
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
  function play(node, keyframes, { duration = 'base', easing = 'out' } = {}) {
    if (!node?.animate || off()) return null;
    try { return node.animate(keyframes, { duration: length(duration), easing: EASING[easing] || easing }); } catch { return null; }
  }
  function enterFrames(from) {
    const [x, y] = FROM[from] || FROM.above;
    // `translate` adds to the element's own transform instead of replacing it.
    return x || y ? [{ opacity: 0, translate: `${x * distance()}px ${y * distance()}px` }, { opacity: 1, translate: '0px 0px' }] : [{ opacity: 0 }, { opacity: 1 }];
  }
  // One element that has just been added by a real state change.
  function enter(node, { from = 'above', duration = 'base' } = {}) {
    return off() ? null : play(node, enterFrames(from), { duration, easing: 'out' });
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
      result.set(id, { x: rect.left - box.left + container.scrollLeft, y: rect.top - box.top + container.scrollTop });
    }
    return result;
  }
  // Runs `write` (which rebuilds `container`) and shows what changed: an item
  // whose key was not there arrives, one that changed place slides there, and
  // one that is gone is gone at once. Nothing plays when the keys are the same.
  //   items  selector of the items, any depth
  //   key    node => identity that survives a rebuild
  //   scope  which list this is (a conversation id, a filter). Another scope, and
  //          the first call, is another picture, not a change: nothing plays
  //   from   where a new item comes from: above, below, left, right, none,
  //          or node => one of these
  //   move   false: items that changed place jump
  //   quiet  true: this change is not to be shown (typing in a search field, a drag)
  function update(container, { items, key, scope = '', from = 'above', move = true, quiet = false } = {}, write) {
    let before = null, was = null, state = null;
    try {
      state = states.get(container);
      if (state && state.scope === scope && !quiet && !off()) {
        before = shown(container, items, key);
        if (before.size <= 400) was = places(container, before);
      }
    } catch { was = null; }
    const result = write();
    try { settle(container, { items, key, scope, from, move }, state, before, was); } catch { /* the page is already right */ }
    return result;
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
  function details(root) {
    root.addEventListener('click', event => {
      const box = event.target.closest?.('summary')?.parentElement;
      if (!box?.matches('details') || box.open) return;
      requestAnimationFrame(() => {
        if (box.open) for (const child of box.children) if (!child.matches('summary')) enter(child);
      });
    });
  }

  window.WhiteboxMotion = Object.freeze({ reduced, play, enter, update, arrivals, details, keepBeat });
})();
