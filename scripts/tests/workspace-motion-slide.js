'use strict';
// The sidebar hides and comes back as one piece with everything beside it
// (docs/MOTION.md, SIDE-21 and WS-07). See workspace-motion-app.js for the page helpers.
const whole = require('./sidebar-edge');
module.exports = async function slideChecks({ run, media, assert, win, manager, evaluate }) {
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
      whole: panes().every((node, index) => !layer() || box(node).right - parseFloat(getComputedStyle(node).clipPath.split(' ')[1]) >= box(layer().children[index]).left - 1),
      // The browser may draw the clip some frames late: so far the right side reaches under the pane.
      under: Math.min(...panes().map((node, index) => (layer() ? box(node).right - parseFloat(getComputedStyle(node).clipPath.split(' ')[1]) - box(layer().children[index]).left : 99))) });
    const at = ms => { seek(root, ms); return look(); };
    ${body}`);
  try {
    // A second terminal beside the first: the border between them moves too, half as far.
    await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true })); await until(() => all('#wbCanvas .wb-pane').length === 2 && !state().busy, 'two panes'); await settled();`);
    await sizes();
    const TIMES = [0, 90, 180, 270, 355];
    const seen = await slide(`const rest = look(), out = []; press(); for (const ms of ${JSON.stringify(TIMES)}) out.push(at(ms)); await settled(); const hidden = look(); press(); const back = []; for (const ms of ${JSON.stringify(TIMES)}) back.push(at(ms)); await settled();
      return { rest, out, hidden, back, end: look(), margin, width: innerWidth, layer: Boolean(layer()), left: root.getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity).length };`);
    const why = JSON.stringify(seen), close = (one, other, label) => assert(Math.abs(one - other) <= 1.5, `${label}: ${one}, ${other}: ${why}`);
    const [first, last] = [seen.rest, seen.hidden];
    assert(first.edge > 150 && last.edge === 0 && !seen.layer && !seen.left, why);
    for (const [steps, from, to] of [[seen.out, first, last], [seen.back, last, first]]) {
      steps.forEach((step, index) => {
        const done = (step.edge - from.edge) / (to.edge - from.edge);
        assert(index ? done > (steps[index - 1].edge - from.edge) / (to.edge - from.edge) : Math.abs(done) < .01, `begins where it was and goes one way: ${why}`);
        assert(step.whole && step.under > 40, `no hole in a pane, with a late clip neither: ${why}`);
        close(step.lefts[0] - step.edge, seen.margin, 'the terminals keep touching the sidebar');
        close(step.rights.at(-1), seen.width - seen.margin, 'the right end stays');
        // Both sides of the border between the two are one piece, on its way as far as the sidebar is.
        close(step.lefts[1] - step.rights[0], from.lefts[1] - from.rights[0], 'the gap between the panes stays');
        close(step.lefts[1], from.lefts[1] + (to.lefts[1] - from.lefts[1]) * done, 'the border between the panes goes along');
      });
    }
    seen.out.forEach((step, index) => close(first.edge - step.edge, seen.back[index].edge, 'back is the same way in the other direction'));
    // At its real speed the eye can follow it: no frame of a 60 Hz screen takes a large step of the way.
    const pace = await slide(`const out = []; press(); for (let ms = 0; ms < 400; ms += 1000 / 60) out.push(at(ms).edge); await settled(); press(); await settled(); return out;`);
    const steps = pace.slice(1).map((edge, index) => (pace[index] - edge) / first.edge);
    assert(Math.max(...steps) < .1 && steps.filter(step => step > .01).length >= 16, `an even slide: ${JSON.stringify(pace)}`);
    // Each press gives each terminal one size.
    const told = await sizes(), by = new Map();
    for (const [id] of told) by.set(id, (by.get(id) || 0) + 1);
    assert.deepEqual([...by.values()], [4, 4], `hide and show, twice: one size each per terminal: ${JSON.stringify(told)}`);
    await slide('press(); seek(root, 10); await settled();');
    const once = await sizes();
    assert.deepEqual([once.length, new Set(once.map(([id]) => id)).size], [2, 2], `one size per terminal and press: ${JSON.stringify(once)}`);
    await slide('press(); await settled();'); await sizes();

    // Pressed again halfway, both ways: it turns where it is, and leaves nothing behind.
    const turned = await slide(`const out = []; for (let turn = 0; turn < 2; turn++) { press(); const before = at(165); press(); out.push([before, look()]); at(135); press(); out.push([null, look()]); await settled(); }
      return { out, layer: Boolean(layer()), pictures: [...document.body.children].filter(item => item.shadowRoot && item.inert).length, hidden: root.classList.contains('sidebar-hidden') };`);
    for (const [before, after] of turned.out) if (before) for (const key of ['edge', 'lefts', 'rights']) [before[key]].flat().forEach((value, index) => close(value, [after[key]].flat()[index], `turned back, ${key}`));
    assert.deepEqual([turned.layer, turned.pictures, turned.hidden], [false, 0, false], JSON.stringify(turned));

    // The state does not wait: hidden, the sidebar is out of reach in the same step, though it is still drawn.
    const reach = await slide(`const out = []; $('.wb-sidebar-hide').focus(); press(); seek(root, 40); const field = box($('#wbProjectSearch')); $('#wbProjectSearch').focus();
      out.push(root.classList.contains('sidebar-hidden'), getComputedStyle(side).display, document.activeElement === $('.wb-sidebar-show'), side.contains(document.elementFromPoint(box(side).right - 30, field.top + 5))); await settled(); out.push(getComputedStyle(side).display); press(); await settled(); return out;`);
    assert.deepEqual(reach, [true, 'flex', true, false, 'none'], JSON.stringify(reach));
    // The button that brings it back stands still, so a press on it never misses.
    const button = await slide(`press(); const show = $('.wb-sidebar-show'), out = []; for (const ms of [0, 180]) { seek(root, ms); const { left, top, width, height } = box(show); out.push([left, show.contains(document.elementFromPoint(left + width / 2, top + height / 2))]); } await settled(); out.push([box(show).left, true]); return out;`);
    assert(button.every(([left, hit]) => left === button[2][0] && hit), JSON.stringify(button));
    // ⌘K: the same way in, typing at once, and nothing is scrolled for it.
    const search = await slide(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })); const start = look(), focused = document.activeElement === $('#wbProjectSearch'); document.execCommand('insertText', false, 'a'); const typed = $('#wbProjectSearch').value, scrolled = [root.scrollLeft, side.scrollLeft, document.scrollingElement.scrollLeft];
      const half = at(180); document.execCommand('delete'); await settled(); return { start: start.edge, focused, typed, scrolled, half: half.edge, end: look().edge };`);
    assert(search.start < 1 && search.focused && search.typed === 'a' && search.scrolled.every(value => value === 0) && search.half > 20 && search.half < search.end, JSON.stringify(search));

    // A long list (a picture of it would be too much) goes the same way.
    const long = await slide(`const more = document.createElement('div'); more.innerHTML = '<p><b></b><i></i></p>'.repeat(500); $('.wb-sidebar-scroll').append(more); try { const count = side.querySelectorAll('*').length; press(); const half = at(180).edge; await settled(); press(); const back = at(180).edge; await settled(); return { count, half, back }; } finally { more.remove(); }`);
    assert(long.count > 1500 && long.half > 20 && long.back > 20, JSON.stringify(long));

    // "넓게 보기" and back, with either terminal selected. Going, the one that stays grows from where it was, with
    // its right side at the end of the window from the first moment; back, all of them touch the sidebar and the end.
    await sizes();
    for (const index of [0, 1]) {
      const wide = await slide(`panes()[${index}].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await settled(); const chosen = panes()[${index}], out = [];
        const cut = node => getComputedStyle(node).clipPath.match(/-?[\\d.]+(?=px)/gu)?.map(Number) || [0, 0, 0, 0];
        const visible = () => { const [, right = 0, , left = right] = cut(chosen), at = box(chosen); return [Math.max(at.left, at.left + left), Math.min(at.right, at.right - right)]; };
        const cross = () => { const picture = [...document.body.children].filter(item => item.shadowRoot && item.inert).at(-1); return picture ? Math.max(...[...picture.shadowRoot.children].map(item => box(item).right)) : 0; };
        const was = visible(), button = box(chosen.querySelector('[data-close-terminal]') || chosen.querySelector(':scope > header > button:last-of-type')).right, old = look();
        chosen.querySelector('[data-expand-terminal]').click(); for (const ms of [0, 180]) { seek(root, ms); for (const host of document.body.children) if (host.shadowRoot && host.inert) for (const item of host.shadowRoot.children) for (const animation of item.getAnimations()) animation.currentTime = ms; out.push({ edge: box(side).right, visible: visible(), cross: cross(), behind: layer() && [box(layer().firstChild).left, box(layer().firstChild).right] }); }
        const count = panes().length; await settled(); const full = visible(), last = box(chosen.querySelector(':scope > header > button:last-of-type')).right;
        chosen.querySelector('[data-expand-terminal]').click(); const back = [0, 180].map(at); await settled(); return { was, button, out, count, full, last, back, old, end: look(), layer: Boolean(layer()) };`), told = await sizes();
      const all = `${index}: ${JSON.stringify(wide)}`, near = (one, other, label) => assert(Math.abs(one - other) <= 3, `wide view, ${label}: ${one}, ${other}: ${all}`);
      near(wide.out[0].visible[0], wide.was[0], 'begins at its left side'); near(wide.out[0].behind?.[1] ?? wide.out[0].visible[1], wide.was[1], 'begins at its right side'); near(wide.out[0].cross, wide.button, 'its buttons begin where they were');
      if (index) for (const step of wide.out) { near(step.visible[1], seen.width - seen.margin - 12, 'it is cut off just before its right border'); near(step.cross, wide.button, 'and so do its buttons'); near(step.behind[1], seen.width - seen.margin, 'its right side stays at the end of the window'); assert(step.behind[1] - step.behind[0] > 40, all); }
      assert(wide.out[1].visible[0] < wide.out[0].visible[0] - 20 && wide.count === 1 && !wide.layer, all); near(wide.full[1], seen.width - seen.margin, 'ends whole');
      for (const step of wide.back) { near(step.lefts[0] - step.edge, seen.margin, 'back, touching the sidebar'); near(step.rights.at(-1), seen.width - seen.margin, 'back, nothing opens at the end'); near(step.lefts[1] - step.rights[0], wide.old.lefts[1] - wide.old.rights[0], 'back, nothing opens between them'); assert(step.whole, all); }
      assert(wide.back[0].edge < 1 && wide.back[1].edge > 20, all); assert.deepEqual(wide.end, wide.old, all);
      // Turned back halfway: still from where they are, and nothing goes over the end.
      const turned = await slide(`const button = () => $('#wbCanvas .wb-pane.is-selected [data-expand-terminal]'); button().click(); seek(root, 165); const edge = box(side).right; button().click(); const now = at(0); await settled(); return { edge, now, count: panes().length, pictures: [...document.body.children].filter(item => item.shadowRoot && item.inert).length, layer: Boolean(layer()) };`); await sizes();
      near(turned.now.edge, turned.edge, 'turned back'); near(turned.now.lefts[0] - turned.edge, seen.margin, 'turned back, touching the sidebar'); near(turned.now.rights.at(-1), seen.width - seen.margin, 'turned back, the end');
      assert.deepEqual([turned.count, turned.pictures, turned.layer], [2, 0, false], JSON.stringify(turned));
      const by = {}; for (const [id] of told) by[id] = (by[id] || 0) + 1;
      assert(Object.values(by).every(count => count <= 2), `wide view and back: one size each: ${JSON.stringify(told)}`);
    }

    // The new-chat screen stands in the middle: it goes half as far, from where it was.
    const chat = await slide(`$('[data-workspace-mode=chat]').click(); await until(() => $('#wbCanvas .wb-chat-start'), 'new chat'); await settled(); const text = () => box($('#wbCanvas .wb-chat-start textarea')).left, before = text(), out = [];
      press(); seek(root, 0); out.push(text()); await settled(); const after = text(); press(); seek(root, 0); out.push(text()); await settled(); $('[data-workspace-mode=terminal]').click(); await until(() => panes().length === 2, 'the terminals again'); await settled(); return { before, after, out };`);
    assert(chat.before - chat.after > 50 && Math.abs(chat.out[0] - chat.before) <= 1.5 && Math.abs(chat.out[1] - chat.after) <= 1.5, JSON.stringify(chat));

    // Nothing covers the sidebar on its way, whatever is beside it: terminals, the new chat, a project without terminals.
    await whole({ evaluate, win, name: 'terminals' });
    const visit = (which, shown) => slide(`$('.wb-space[data-space="' + state().spaces[${which}].id + '"]').click(); await until(() => ${shown}, 'project ${which}'); await settled();`);
    await visit(1, `$('#wbCanvas > .wb-empty')`); await whole({ evaluate, win, name: 'no terminal' }); await visit(0, 'panes().length === 2');
    await slide(`$('[data-workspace-mode=chat]').click(); await until(() => $('#wbCanvas .wb-chat-start'), 'new chat'); await settled();`);
    await whole({ evaluate, win, name: 'new chat' });
    await slide(`$('[data-workspace-mode=terminal]').click(); await until(() => panes().length === 2, 'the terminals again'); await settled();`); await sizes();

    // In a small window its box changes width: the box goes with its left side, the words above it with their middle.
    const size = win.getContentSize(); win.setContentSize(640, 600);
    const small = await slide(`await until(() => innerWidth === 640, 'a small window'); $('[data-workspace-mode=chat]').click(); await until(() => $('#wbCanvas .wb-chat-start'), 'new chat'); await settled(); const now = () => { const title = box($('.wb-start-body h2')), text = box($('.wb-start-body textarea')); return [title.left + title.width / 2, text.left, text.width]; }, out = [now()];
      for (let turn = 0; turn < 2; turn++) { press(); seek(root, 0); out.push(now()); await settled(); out.push(now()); } return out;`);
    await whole({ evaluate, win, name: 'new chat, small window' });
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
    console.log('PASS motion, sidebar slide: sidebar, terminals and the border between them move as one piece, back the same way, turned from where they are; nothing covers the sidebar inside its edge; one size per terminal and press; out of reach at once; ⌘K, long lists, wide view, new chat, composition, reduced motion');
  } finally { manager.resize = resize; }
};
