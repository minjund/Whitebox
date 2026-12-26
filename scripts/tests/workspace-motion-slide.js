'use strict';
// The sidebar hides and comes back as one piece with everything beside it
// (docs/MOTION.md, SIDE-21 and WS-07). See workspace-motion-app.js for the page helpers.
module.exports = async function slideChecks({ run, media, assert, win, manager }) {
  const resizes = [], resize = manager.resize;
  manager.resize = function(...args) { resizes.push(args); return resize.apply(this, args); };
  // What the terminals were told since the last call, once nothing more comes.
  const sizes = async () => { for (let count = -1; count !== resizes.length;) { count = resizes.length; await run('await wait(200); await frame(); await tick();'); } return resizes.splice(0); };
  const slide = body => run(`
    const root = document.querySelector('#terminalWorkspace'), box = node => node.getBoundingClientRect(), side = $('.wb-sidebar'), press = () => $(root.classList.contains('sidebar-hidden') ? '.wb-sidebar-show' : '.wb-sidebar-hide').click();
    const layer = () => $('.wb-main > [aria-hidden=true][inert]'), panes = () => all('#wbCanvas .wb-pane'), margin = parseFloat(getComputedStyle($('#wbCanvas')).marginRight);
    // What the eye sees of each pane: its left side, and its right side, which is drawn under it.
    const look = () => ({ edge: side.getClientRects().length ? box(side).right : 0, lefts: panes().map(node => box(node).left), rights: panes().map((node, index) => (layer() ? box(layer().children[index]).right : box(node).right)),
      // No hole between the visible part of the pane and its right side.
      whole: panes().every((node, index) => !layer() || box(node).right - parseFloat(getComputedStyle(node).clipPath.split(' ')[1]) >= box(layer().children[index]).left - 1) });
    const at = ms => { seek(root, ms); return look(); };
    ${body}`);
  try {
    // A second terminal beside the first: the border between them moves too, half as far.
    await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true })); await until(() => all('#wbCanvas .wb-pane').length === 2 && !state().busy, 'two panes'); await settled();`);
    await sizes();
    const TIMES = [0, 60, 120, 180, 235];
    const seen = await slide(`const rest = look(), out = []; press(); for (const ms of ${JSON.stringify(TIMES)}) out.push(at(ms)); await settled(); const hidden = look(); press(); const back = []; for (const ms of ${JSON.stringify(TIMES)}) back.push(at(ms)); await settled();
      return { rest, out, hidden, back, end: look(), margin, width: innerWidth, layer: Boolean(layer()), left: root.getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity).length };`);
    const why = JSON.stringify(seen), close = (one, other, label) => assert(Math.abs(one - other) <= 1.5, `${label}: ${one}, ${other}: ${why}`);
    const [first, last] = [seen.rest, seen.hidden];
    assert(first.edge > 150 && last.edge === 0 && !seen.layer && !seen.left, why);
    for (const [steps, from, to] of [[seen.out, first, last], [seen.back, last, first]]) {
      steps.forEach((step, index) => {
        const done = (step.edge - from.edge) / (to.edge - from.edge);
        assert(index ? done > (steps[index - 1].edge - from.edge) / (to.edge - from.edge) : Math.abs(done) < .01, `begins where it was and goes one way: ${why}`);
        assert(step.whole, `no hole in a pane: ${why}`);
        close(step.lefts[0] - step.edge, seen.margin, 'the terminals keep touching the sidebar');
        close(step.rights.at(-1), seen.width - seen.margin, 'the right end stays');
        // Both sides of the border between the two are one piece, on its way as far as the sidebar is.
        close(step.lefts[1] - step.rights[0], from.lefts[1] - from.rights[0], 'the gap between the panes stays');
        close(step.lefts[1], from.lefts[1] + (to.lefts[1] - from.lefts[1]) * done, 'the border between the panes goes along');
      });
    }
    seen.out.forEach((step, index) => close(first.edge - step.edge, seen.back[index].edge, 'back is the same way in the other direction'));
    // Each press gives each terminal one size.
    const told = await sizes(), by = new Map();
    for (const [id] of told) by.set(id, (by.get(id) || 0) + 1);
    assert.deepEqual([...by.values()], [2, 2], `hide and show: one size each per terminal: ${JSON.stringify(told)}`);
    await slide('press(); seek(root, 10); await settled();');
    const once = await sizes();
    assert.deepEqual([once.length, new Set(once.map(([id]) => id)).size], [2, 2], `one size per terminal and press: ${JSON.stringify(once)}`);
    await slide('press(); await settled();'); await sizes();

    // Pressed again halfway, both ways: it turns where it is, and leaves nothing behind.
    const turned = await slide(`const out = []; for (let turn = 0; turn < 2; turn++) { press(); const before = at(110); press(); out.push([before, look()]); at(90); press(); out.push([null, look()]); await settled(); }
      return { out, layer: Boolean(layer()), pictures: [...document.body.children].filter(item => item.shadowRoot && item.inert).length, hidden: root.classList.contains('sidebar-hidden') };`);
    for (const [before, after] of turned.out) if (before) for (const key of ['edge', 'lefts', 'rights']) [before[key]].flat().forEach((value, index) => close(value, [after[key]].flat()[index], `turned back, ${key}`));
    assert.deepEqual([turned.layer, turned.pictures, turned.hidden], [false, 0, false], JSON.stringify(turned));

    // The state does not wait: hidden, the sidebar is out of reach in the same step, though it is still drawn.
    const reach = await slide(`const out = []; $('.wb-sidebar-hide').focus(); press(); seek(root, 40); const field = box($('#wbProjectSearch')); $('#wbProjectSearch').focus();
      out.push(root.classList.contains('sidebar-hidden'), getComputedStyle(side).display, document.activeElement === $('.wb-sidebar-show'), side.contains(document.elementFromPoint(box(side).right - 30, field.top + 5))); await settled(); out.push(getComputedStyle(side).display); press(); await settled(); return out;`);
    assert.deepEqual(reach, [true, 'flex', true, false, 'none'], JSON.stringify(reach));
    // The button that brings it back stands still, so a press on it never misses.
    const button = await slide(`press(); const show = $('.wb-sidebar-show'), out = []; for (const ms of [0, 120]) { seek(root, ms); const { left, top, width, height } = box(show); out.push([left, show.contains(document.elementFromPoint(left + width / 2, top + height / 2))]); } await settled(); out.push([box(show).left, true]); return out;`);
    assert(button.every(([left, hit]) => left === button[2][0] && hit), JSON.stringify(button));
    // ⌘K: the same way in, typing at once, and nothing is scrolled for it.
    const search = await slide(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })); const start = look(), focused = document.activeElement === $('#wbProjectSearch'); document.execCommand('insertText', false, 'a'); const typed = $('#wbProjectSearch').value, scrolled = [root.scrollLeft, side.scrollLeft, document.scrollingElement.scrollLeft];
      const half = at(120); document.execCommand('delete'); await settled(); return { start: start.edge, focused, typed, scrolled, half: half.edge, end: look().edge };`);
    assert(search.start < 1 && search.focused && search.typed === 'a' && search.scrolled.every(value => value === 0) && search.half > 20 && search.half < search.end, JSON.stringify(search));

    // A long list (a picture of it would be too much) goes the same way.
    const long = await slide(`const more = document.createElement('div'); more.innerHTML = '<p><b></b><i></i></p>'.repeat(500); $('.wb-sidebar-scroll').append(more); try { const count = side.querySelectorAll('*').length; press(); const half = at(120).edge; await settled(); press(); const back = at(120).edge; await settled(); return { count, half, back }; } finally { more.remove(); }`);
    assert(long.count > 1500 && long.half > 20 && long.back > 20, JSON.stringify(long));

    // "넓게 보기" and back: the sidebar the same way, the canvas along with it; what the panes do in it is not checked here.
    const wide = await slide(`const canvas = () => box($('#wbCanvas')).left; $('#wbCanvas .wb-pane.is-selected [data-expand-terminal]').click(); const out = []; for (const ms of [0, 120]) { seek(root, ms); out.push(box(side).right - canvas()); } const count = panes().length; await settled(); $('[data-expand-terminal]').click(); for (const ms of [0, 120]) { seek(root, ms); out.push(box(side).right - canvas()); } await settled(); return { out, count, end: panes().length, layer: Boolean(layer()) };`);
    assert(wide.out.every(gap => Math.abs(gap + seen.margin) <= 1.5) && wide.count === 1 && wide.end === 2 && !wide.layer, JSON.stringify(wide));

    // The new-chat screen stands in the middle: it goes half as far, from where it was.
    const chat = await slide(`$('[data-workspace-mode=chat]').click(); await until(() => $('#wbCanvas .wb-chat-start'), 'new chat'); await settled(); const text = () => box($('#wbCanvas .wb-chat-start textarea')).left, before = text(), out = [];
      press(); seek(root, 0); out.push(text()); await settled(); const after = text(); press(); seek(root, 0); out.push(text()); await settled(); $('[data-workspace-mode=terminal]').click(); await until(() => panes().length === 2, 'the terminals again'); await settled(); return { before, after, out };`);
    assert(chat.before - chat.after > 50 && Math.abs(chat.out[0] - chat.before) <= 1.5 && Math.abs(chat.out[1] - chat.after) <= 1.5, JSON.stringify(chat));

    // In a small window its box changes width: the box goes with its left side, the words above it with their middle.
    const size = win.getContentSize(); win.setContentSize(640, 600);
    const small = await slide(`await until(() => innerWidth === 640, 'a small window'); $('[data-workspace-mode=chat]').click(); await until(() => $('#wbCanvas .wb-chat-start'), 'new chat'); await settled(); const now = () => { const title = box($('.wb-start-body h2')), text = box($('.wb-start-body textarea')); return [title.left + title.width / 2, text.left, text.width]; }, out = [now()];
      for (let turn = 0; turn < 2; turn++) { press(); seek(root, 0); out.push(now()); await settled(); out.push(now()); } return out;`);
    win.setContentSize(...size);
    await slide(`await until(() => innerWidth === ${size[0]}, 'the window again'); $('[data-workspace-mode=terminal]').click(); await until(() => panes().length === 2, 'the terminals again'); await settled();`); await sizes();
    assert(small[2][2] - small[0][2] > 50 && [[0, 1], [2, 3]].every(([rest, start]) => [0, 1].every(index => Math.abs(small[rest][index] - small[start][index]) <= 1.5)), JSON.stringify(small));

    // Nothing slides under an open composition, and one that begins ends the slide.
    const composed = await slide(`const input = $('#wbCanvas textarea'), out = []; const send = type => input.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: 'ㅎ' }));
      send('compositionstart'); press(); out.push(moving(root).length, getComputedStyle(side).display); send('compositionend'); press(); out.push(moving(side).length > 0); send('compositionstart'); out.push(moving(root).length, look().edge > 150); send('compositionend'); return out;`);
    assert.deepEqual(composed, [0, 'none', true, 0, true], JSON.stringify(composed));

    await media('reduce'); await sizes();
    assert.deepEqual(await slide(`const out = []; for (let turn = 0; turn < 2; turn++) { press(); out.push(root.getAnimations({ subtree: true }).length, Boolean(layer()), getComputedStyle(side).display); } return out;`), [0, false, 'none', 0, false, 'flex'], 'reduced motion: the final state at once');
    await media('no-preference');
    await run(`const last = all('#wbCanvas .wb-pane').at(-1).dataset.terminalId; await WhiteboxWorkspace.trashInstance(last); await until(() => all('#wbCanvas .wb-pane').length === 1 && !state().busy, 'one pane'); await settled();`);
    console.log('PASS motion, sidebar slide: sidebar, terminals and the border between them move as one piece, back the same way, turned from where they are; one size per terminal and press; out of reach at once; ⌘K, long lists, wide view, new chat, composition, reduced motion');
  } finally { manager.resize = resize; }
};
