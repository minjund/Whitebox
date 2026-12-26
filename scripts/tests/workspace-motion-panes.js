'use strict';
// Terminals on the canvas and dragging them, rows WS and DRAG of docs/MOTION.md.
const { ipcMain } = require('electron');

module.exports = async function paneChecks({ run, watch, media, assert, win, manager, waitFor }) {
  const cdp = win.webContents.debugger, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const mouse = (type, point, held) => cdp.sendCommand('Input.dispatchMouseEvent', { type, x: Math.round(point.x), y: Math.round(point.y), button: held || type === 'mouseReleased' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  // How often each terminal program is told a new size.
  const resizes = [], resize = manager.resize;
  manager.resize = function(...args) { resizes.push(args); return resize.apply(this, args); };
  const panes = `const panes = () => Object.fromEntries(all('#wbCanvas .wb-pane').map((node, index) => [index, node.getAnimations().filter(item => item.playState === 'running' && !item.transitionProperty).map(kind).join('+')]));
    const settledPanes = () => until(() => !state().busy && all('#wbCanvas .wb-pane').length && !$('#wbCanvas .wb-pane-loading') && state().sessions.every(item => item.pid > 0), 'panes ready');`;
  const grows = moved => Object.values(moved).filter(Boolean).join();
  const split = label => run(`${panes} const before = all('#wbCanvas .wb-pane').length; $('[data-action=split]') ? $('[data-action=split]').click() : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true }));
    await until(() => all('#wbCanvas .wb-pane').length === before + 1, 'split ${label}'); const moved = panes(); await settledPanes(); await settled();
    return { moved, typing: Boolean(document.activeElement.closest('.wb-pane.is-selected')), left: panes() };`);
  // Every size that is to come has been sent: none in three frames, however long a frame takes.
  const sizes = async () => { for (let count = -1; count !== resizes.length;) { count = resizes.length; await run('await wait(200); await frame(); await tick();'); } return resizes.splice(0); };
  try {
    const first = await split('one'), withMotion = await sizes();
    assert.deepEqual([first.moved, first.typing, first.left], [{ 0: '', 1: 'enter' }, true, { 0: '', 1: '' }], JSON.stringify(first));
    await media('reduce');
    const second = await split('two, still'), without = await sizes();
    assert.deepEqual([second.moved, second.typing], [{ 0: '', 1: '', 2: '' }, true], JSON.stringify(second));
    await media('no-preference');
    // One final size per terminal that changed, as without motion.
    for (const sent of [withMotion, without]) assert(sent.length && new Set(sent.map(item => item[0])).size === sent.length, `each terminal gets one size: ${JSON.stringify(sent)}`);

    // Dragging a pane to the other side of the next one: the mark fades in once, the panes slide.
    const place = selector => run(`const box = ${selector}.getBoundingClientRect(); return { x: box.x, y: box.y, w: box.width, h: box.height };`);
    const at = index => `all('#wbCanvas .wb-pane')[${index}]`;
    const drag = async () => {
      const head = await place(`${at(1)}.querySelector('header .wb-pane-title')`), target = await place(at(2)), from = { x: head.x + 3, y: head.y + 4 };
      await mouse('mouseMoved', from); await mouse('mousePressed', from, true); await mouse('mouseMoved', { x: from.x + 12, y: from.y + 12 }, true);
      return (dx, dy) => ({ x: target.x + target.w * dx, y: target.y + target.h * dy });
    };
    // The first drop changes the sizes (three columns).
    const landing = `${panes} const ids = () => all('#wbCanvas .wb-pane').map(node => node.dataset.terminalId).join(), was = ids(); await until(() => ids() !== was, 'dropped'); const moved = panes();`;
    let over = await drag(); await mouse('mouseMoved', over(.8, .5), true);
    const landed = await watch(`${landing} await settled(); return moved;`); await mouse('mouseReleased', over(.8, .5));
    assert.deepEqual(await landed(), { 0: '', 1: '', 2: '' }, 'a new size is not animated');
    const order = await run(`return all('#wbCanvas .wb-pane').map(node => node.dataset.terminalId);`);
    const ghost = await watch(`await until(() => $('.wb-drag-ghost:not([hidden])'), 'small copy'); return playing('.wb-drag-ghost').join();`);
    over = await drag();
    assert.equal(await ghost(), 'opacity', 'the small copy fades in');
    const marks = `const mark = () => { const node = ${at(2)}, item = node.getAnimations({ subtree: true }).find(one => one.effect.pseudoElement === '::after'); return [node.dataset.dropDirection, item ? 'fading' : 'full']; };`;
    const marked = await watch(`${marks} await until(() => ${at(2)}.dataset.dropDirection, 'marked'); return mark();`);
    await mouse('mouseMoved', over(.8, .5), true);
    assert.deepEqual(await marked(), ['right', 'fading']);
    await run(`await settled(); window.fades = 0; ${at(2)}.addEventListener('transitionrun', event => { if (event.pseudoElement === '::after') window.fades++; });`);
    for (const step of [.55, .6, .7, .65]) await mouse('mouseMoved', over(step + .1, step), true);
    assert.deepEqual(await run(`${marks} const now = mark(); await frame(); return [...now, window.fades];`), ['right', 'full', 0], 'moving on inside the same half does not start it over');
    await mouse('mouseMoved', over(.1, .5), true);
    assert.deepEqual(await run(`${marks} return [mark()[0], ${at(2)}.dataset.dropLabel.length > 0, all('[data-drop-direction]').length];`), ['left', true, 1]);
    await mouse('mouseMoved', over(.8, .5), true);
    const drop = await watch(`${landing} const now = ids().split(','), clip = getComputedStyle(all('#wbCanvas .wb-pane')[1].parentElement).overflow; await settled();
      return { now, moved, clip, clipAfter: getComputedStyle(all('#wbCanvas .wb-pane')[1].parentElement).overflow, ghost: all('.wb-drag-ghost, [data-drop-direction]').length, left: panes() };`);
    await mouse('mouseReleased', over(.8, .5)); const dropped = await drop();
    assert.deepEqual(dropped, { now: [order[0], order[2], order[1]], moved: { 0: '', 1: 'move', 2: 'move' }, clip: 'visible', clipAfter: 'hidden', ghost: 0, left: { 0: '', 1: '', 2: '' } }, JSON.stringify(dropped));

    // Another project (empty), back again, the same again; wide view and back.
    const visits = await run(`${panes} const seen = [], [one, two] = state().spaces.map(item => item.id), visit = id => $('.wb-space[data-space="' + id + '"]').click(), empty = () => playing('#wbCanvas > .wb-empty > *').join();
      visit(two); seen.push(all('#wbCanvas > .wb-empty').length, empty()); await settled(); visit(two); seen.push(empty());
      visit(one); seen.push(Object.values(panes()).join()); await settled(); visit(one); seen.push(Object.values(panes()).join());
      const typed = () => Boolean(document.activeElement.closest('.wb-pane.is-selected')); seen.push(await until(typed, 'typing'));
      $('.wb-pane.is-selected [data-expand-terminal]').click(); seen.push(all('#wbCanvas .wb-pane').length, Object.values(panes()).join()); await settled();
      $('.wb-pane.is-selected [data-expand-terminal]').click(); const back = panes(); seen.push(Object.values(back).sort().join(), playing('.wb-sidebar').join()); await settled(); return seen;`);
    assert.deepEqual(visits, [1, 'enter,enter,enter,enter', ',,,', 'enter,enter,enter', ',,', true, 1, 'grow', 'enter+grow,enter+grow,grow', 'move'], JSON.stringify(visits));
    // Selecting a pane that is on screen fades its colours; nothing is drawn again.
    assert.deepEqual(await run(`const other = $('#wbCanvas .wb-pane:not(.is-selected)'); other.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return [other.classList.contains('is-selected'), playing('.wb-pane.is-selected').join().includes('box-shadow'), playing('.wb-pane.is-selected > header').join().includes('background-color')];`), [true, true, true]);
    // The same failure again and again is one message.
    // While a terminal counts as out, its window is told its name and state: without an answer that would be another, real message.
    const quiet = ['terminal-window:title', 'terminal-window:state'];
    for (const name of quiet) ipcMain.handle(name, () => ({ ok: true }));
    ipcMain.removeHandler('terminal-window:open');
    let failure = 'first';
    ipcMain.handle('terminal-window:open', () => { throw new Error(failure); });
    const fail = () => run(`await WhiteboxWorkspace.popOut(state().activeId).catch?.(() => {}); return [$('#wbError').hidden, $('#wbError').textContent.includes('${failure}'), playing('#wbError').join()];`);
    const errors = [await fail()]; await run('await settled();');
    await run(`$('#wbError').firstElementChild.dataset.same = 'yes';`); errors.push(await fail(), await run(`return $('#wbError').firstElementChild.dataset.same || '';`));
    failure = 'second'; errors.push(await fail());
    errors.push(await run(`$('#wbError button').click(); return [$('#wbError').hidden, $('#wbError').getClientRects().length];`));
    ipcMain.removeHandler('terminal-window:open'); ipcMain.handle('terminal-window:open', () => ({ ok: true }));
    for (const name of quiet) ipcMain.removeHandler(name);
    assert.deepEqual(errors, [[false, true, 'enter'], [false, true, ''], 'yes', [false, true, 'enter'], [true, 0]], JSON.stringify(errors));
    // Moving a terminal to the trash: gone at once, what gets its room opens into it.
    const trashed = await run(`${panes} const id = all('#wbCanvas .wb-pane')[2].dataset.terminalId; await WhiteboxWorkspace.trashInstance(id); const now = all('#wbCanvas .wb-pane').length, moved = panes(); await settled(); return [now, moved, panes(), all('#wbCanvas .wb-pane').map(node => getComputedStyle(node).clipPath)];`);
    assert.deepEqual([trashed[0], grows(trashed[1]), trashed[2], trashed[3]], [2, 'grow', { 0: '', 1: '' }, ['none', 'none']], JSON.stringify(trashed));

    // Rules of the pane slide itself, in a canvas of its own.
    assert.deepEqual(await run(`const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:200px;display:flex'; document.querySelector('#terminalWorkspace').append(box);
      let ready = false; const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => ready }), nodes = {};
      const pane = id => nodes[id] ||= Object.assign(document.createElement('section'), { className: 'wb-pane', innerHTML: '<textarea></textarea>' });
      const draw = (ids, still = false) => { motion.panes(box, { screen: () => '', still }, () => { box.replaceChildren(...ids.map(id => { const node = pane(id); node.dataset.terminalId = id; node.style.flex = '1'; return node; })); }); return ids.map(id => nodes[id].getAnimations().filter(item => !item.transitionProperty).map(item => kind(item).split(' ')[0]).join()).join('|'); };
      const x = id => nodes[id].getBoundingClientRect().left, seen = [];
      try {
        seen.push(draw(['a', 'b', 'c'])); ready = true; seen.push(draw(['a', 'b', 'c']), draw(['c', 'a', 'b'], true)); // startup; a held divider
        seen.push(draw(['a', 'b', 'c'])); seek(box, 80); const before = x('c'); draw(['a', 'b', 'c']); seen.push(Math.abs(x('c') - before) < 1, nodes.c.getAnimations().filter(item => !item.transitionProperty).length); // again halfway: it goes on
        const middle = x('a'); draw(['c', 'b', 'a']); seen.push(Math.abs(x('a') - middle) < 1); // turned round halfway: from where it was
        await rest(box); seen.push([x('c'), x('b'), x('a')].map(value => Math.round(value / 200)).join(), box.getAnimations({ subtree: true }).length);
        nodes.a.firstChild.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); seen.push(draw(['a', 'b', 'c'])); // composing text
        seen.push(draw(['a', 'b', 'c', 'd'])); // room for a fourth: 200 to 150 px, sizes change at once, the new one arrives
      } finally { box.remove(); } return seen;`), ['||', '||', '||', 'move|move|move', true, 1, true, '0,1,2', 0, '||', '|||enter'], 'pane slides');
    // A pane that got bigger opens from its old place; its box, so its terminal, has the final size from the first picture on.
    const open = await run(`const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:200px;display:flex'; document.querySelector('#terminalWorkspace').append(box);
      const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => true }), nodes = {};
      const pane = id => nodes[id] ||= Object.assign(document.createElement('section'), { className: 'wb-pane', innerHTML: '<textarea></textarea>' });
      const draw = ids => motion.panes(box, { screen: () => '' }, () => box.replaceChildren(...ids.map(id => { const node = pane(id); node.dataset.terminalId = id; node.style.flex = '1'; return node; })));
      const list = () => nodes.b.getAnimations().filter(item => !item.transitionProperty), cut = () => getComputedStyle(nodes.b).clipPath, left = () => { const side = cut().match(/-?[\\d.]+(?=px)/gu).map(Number); return Math.round(side[3] ?? side[1] ?? side[0]); };
      try {
        draw(['a', 'b']); await rest(box); const seen = {}; draw(['b']); seen.first = [left(), nodes.b.offsetWidth, list().length];
        seek(box, 100); const middle = left(); draw(['b']); seen.on = [left() === middle, middle > 0 && middle < 300, list().length]; // written again: it goes on
        draw(['a', 'b']); seen.back = [cut(), list().filter(item => item.effect.getKeyframes()[0].clipPath).length]; await rest(box); // turned round: no clip stays
        draw(['b']); seek(box, 60); nodes.b.firstChild.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); seen.composing = [cut(), list().length]; // composing text: open at once
        draw(['a', 'b']); await rest(box); nodes.b.firstChild.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); draw(['b']); seen.held = [cut(), list().length];
        motion.panes(box, { screen: () => '' }, () => { box.style.left = '90px'; }); seen.moved = list().length; return seen; // the whole canvas elsewhere: not the pane's
      } finally { box.remove(); }`);
    assert.deepEqual(open, { first: [300, 600, 1], on: [true, true, 1], back: ['none', 0], composing: ['none', 0], held: ['none', 0], moved: 0 }, JSON.stringify(open));
    await media('reduce');
    assert.deepEqual(await run(`${panes} const button = () => $('.wb-pane.is-selected [data-expand-terminal]'), seen = []; for (let turn = 0; turn < 2; turn++) { button().click(); seen.push(Object.values(panes()).join('')); await settled(); await frame(); } return seen;`), ['', ''], 'reduced: a pane is wide at once');
    assert.deepEqual(await run(`${panes} const [one, two] = state().spaces.map(item => item.id), seen = []; for (const id of [two, one]) { $('.wb-space[data-space="' + id + '"]').click(); seen.push($('#wbCanvas').getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity).length); } return seen;`), [0, 0], 'reduced');
    await media('no-preference');
    console.log(`PASS motion, terminals: a split sends one final size per terminal (${JSON.stringify(withMotion.map(item => item.slice(1)))}) and keeps typing, panes slide or arrive once, the drop mark fades once, a repeated error is one message, held dividers, composition and reduced motion stay still`);
  } finally { manager.resize = resize; }
};
