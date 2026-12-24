'use strict';
// Terminals on the canvas and dragging them, rows WS and DRAG of docs/MOTION.md.
const { ipcMain } = require('electron');

module.exports = async function paneChecks({ run, media, assert, win, manager, waitFor }) {
  const cdp = win.webContents.debugger, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const mouse = (type, point, held) => cdp.sendCommand('Input.dispatchMouseEvent', { type, x: Math.round(point.x), y: Math.round(point.y), button: held || type === 'mouseReleased' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  // How often each terminal program is told a new size.
  const resizes = [], resize = manager.resize;
  manager.resize = function(...args) { resizes.push(args); return resize.apply(this, args); };
  const panes = `const panes = () => Object.fromEntries(all('#wbCanvas .wb-pane').map((node, index) => [index, node.getAnimations().filter(item => item.playState === 'running' && !item.transitionProperty).map(kind).join('+')]));
    const settledPanes = () => until(() => !state().busy && all('#wbCanvas .wb-pane').length && !$('#wbCanvas .wb-pane-loading') && state().sessions.every(item => item.pid > 0), 'panes ready');`;
  const split = label => run(`${panes} const before = all('#wbCanvas .wb-pane').length; $('[data-action=split]') ? $('[data-action=split]').click() : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true }));
    await until(() => all('#wbCanvas .wb-pane').length === before + 1, 'split ${label}'); await wait(0); const moved = panes(); await settledPanes(); await wait(400);
    return { moved, typing: Boolean(document.activeElement.closest('.wb-pane.is-selected')), left: panes() };`);
  try {
    const first = await split('one'), withMotion = resizes.splice(0);
    assert.deepEqual([first.moved, first.typing, first.left], [{ 0: '', 1: 'enter' }, true, { 0: '', 1: '' }], JSON.stringify(first));
    await media('reduce');
    const second = await split('two, still'), without = resizes.splice(0);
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
    // The first drop changes the sizes (three columns): the panes are simply there.
    let over = await drag(); await mouse('mouseMoved', over(.8, .5), true); await mouse('mouseReleased', over(.8, .5));
    assert.deepEqual(await run(`${panes} const now = panes(); await wait(400); return now;`), { 0: '', 1: '', 2: '' }, 'a new size is not animated');
    const order = await run(`return all('#wbCanvas .wb-pane').map(node => node.dataset.terminalId);`);
    over = await drag();
    assert.equal(await run(`return $('.wb-drag-ghost').getAnimations().map(kind).join();`), 'opacity', 'the small copy fades in');
    const marks = `const mark = () => { const node = ${at(2)}, item = node.getAnimations({ subtree: true }).find(one => one.effect.pseudoElement === '::after'); return [node.dataset.dropDirection, item ? 'fading' : 'full']; };`;
    await mouse('mouseMoved', over(.8, .5), true);
    assert.deepEqual(await run(`${marks} return mark();`), ['right', 'fading']);
    await pause(200);
    for (const step of [.55, .6, .7, .65]) await mouse('mouseMoved', over(step + .1, step), true);
    assert.deepEqual(await run(`${marks} return mark();`), ['right', 'full'], 'moving on inside the same half does not start it over');
    await mouse('mouseMoved', over(.1, .5), true);
    assert.deepEqual(await run(`${marks} return [mark()[0], ${at(2)}.dataset.dropLabel.length > 0, all('[data-drop-direction]').length];`), ['left', true, 1]);
    await mouse('mouseMoved', over(.8, .5), true); await mouse('mouseReleased', over(.8, .5));
    const dropped = await run(`${panes} const now = all('#wbCanvas .wb-pane').map(node => node.dataset.terminalId), moved = panes(), clip = getComputedStyle(all('#wbCanvas .wb-pane')[1].parentElement).overflow; await wait(400);
      return { now, moved, clip, clipAfter: getComputedStyle(all('#wbCanvas .wb-pane')[1].parentElement).overflow, ghost: all('.wb-drag-ghost, [data-drop-direction]').length, left: panes() };`);
    assert.deepEqual(dropped, { now: [order[0], order[2], order[1]], moved: { 0: '', 1: 'move', 2: 'move' }, clip: 'visible', clipAfter: 'hidden', ghost: 0, left: { 0: '', 1: '', 2: '' } }, JSON.stringify(dropped));

    // Another project (empty), back again, the same again; wide view and back.
    const visits = await run(`${panes} const seen = [], [one, two] = state().spaces.map(item => item.id), visit = id => $('.wb-space[data-space="' + id + '"]').click(), empty = () => playing('#wbCanvas > .wb-empty').join();
      visit(two); seen.push(all('#wbCanvas > .wb-empty').length, empty()); await wait(300); visit(two); seen.push(empty());
      visit(one); seen.push(Object.values(panes()).join()); await wait(300); visit(one); seen.push(Object.values(panes()).join());
      const typed = () => Boolean(document.activeElement.closest('.wb-pane.is-selected')); await frame(); seen.push(typed());
      $('.wb-pane.is-selected [data-expand-terminal]').click(); seen.push(all('#wbCanvas .wb-pane').length, Object.values(panes()).join()); await wait(200);
      $('.wb-pane.is-selected [data-expand-terminal]').click(); const back = panes(); seen.push(Object.values(back).sort().join(), playing('.wb-sidebar').join()); await wait(400); return seen;`);
    assert.deepEqual(visits, [1, 'enter', '', 'enter,enter,enter', ',,', true, 1, '', ',enter,enter', 'enter'], JSON.stringify(visits));
    // Selecting a pane that is on screen fades its colours; nothing is drawn again.
    assert.deepEqual(await run(`const other = $('#wbCanvas .wb-pane:not(.is-selected)'); other.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await frame(); return [other.classList.contains('is-selected'), playing('.wb-pane.is-selected').join().includes('box-shadow'), playing('.wb-pane.is-selected > header').join().includes('background-color')];`), [true, true, true]);
    // The same failure again and again is one message.
    ipcMain.removeHandler('terminal-window:open');
    let failure = 'first';
    ipcMain.handle('terminal-window:open', () => { throw new Error(failure); });
    const fail = () => run(`await WhiteboxWorkspace.popOut(state().activeId).catch?.(() => {}); await wait(80); return [$('#wbError').hidden, $('#wbError').textContent.includes('${failure}'), playing('#wbError').join()];`);
    const errors = [await fail()]; await pause(250);
    await run(`$('#wbError').firstElementChild.dataset.same = 'yes';`); errors.push(await fail(), await run(`return $('#wbError').firstElementChild.dataset.same || '';`));
    failure = 'second'; errors.push(await fail());
    errors.push(await run(`$('#wbError button').click(); return [$('#wbError').hidden, $('#wbError').getClientRects().length];`));
    ipcMain.removeHandler('terminal-window:open'); ipcMain.handle('terminal-window:open', () => ({ ok: true }));
    assert.deepEqual(errors, [[false, true, 'enter'], [false, true, ''], 'yes', [false, true, 'enter'], [true, 0]], JSON.stringify(errors));
    // Moving a terminal to the trash: gone at once, the others only take their place.
    const trashed = await run(`${panes} const id = all('#wbCanvas .wb-pane')[2].dataset.terminalId; await WhiteboxWorkspace.trashInstance(id); const now = all('#wbCanvas .wb-pane').length; await wait(400); return [now, panes()];`);
    assert.deepEqual(trashed, [2, { 0: '', 1: '' }], JSON.stringify(trashed));

    // Rules of the pane slide itself, in a canvas of its own.
    assert.deepEqual(await run(`const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:200px;display:flex'; document.querySelector('#terminalWorkspace').append(box);
      let ready = false; const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => ready }), nodes = {};
      const pane = id => nodes[id] ||= Object.assign(document.createElement('section'), { className: 'wb-pane', innerHTML: '<textarea></textarea>' });
      const draw = (ids, still = false) => { motion.panes(box, { screen: () => '', still }, () => { box.replaceChildren(...ids.map(id => { const node = pane(id); node.dataset.terminalId = id; node.style.flex = '1'; return node; })); }); return ids.map(id => nodes[id].getAnimations().filter(item => !item.transitionProperty).map(item => kind(item).split(' ')[0]).join()).join('|'); };
      const x = id => nodes[id].getBoundingClientRect().left, seen = [];
      try {
        seen.push(draw(['a', 'b', 'c'])); ready = true; seen.push(draw(['a', 'b', 'c']), draw(['c', 'a', 'b'], true)); // startup; a held divider
        seen.push(draw(['a', 'b', 'c'])); await wait(80); const before = x('c'); draw(['a', 'b', 'c']); seen.push(Math.abs(x('c') - before) < 40, nodes.c.getAnimations().filter(item => !item.transitionProperty).length); // again halfway: it goes on
        const middle = x('a'); draw(['c', 'b', 'a']); seen.push(Math.abs(x('a') - middle) < 40); // turned round halfway: from where it was
        await wait(330); seen.push([x('c'), x('b'), x('a')].map(value => Math.round(value / 200)).join(), box.getAnimations({ subtree: true }).length);
        nodes.a.firstChild.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); seen.push(draw(['a', 'b', 'c'])); // composing text
        seen.push(draw(['a', 'b', 'c', 'd'])); // room for a fourth: 200 to 150 px, sizes change at once, the new one arrives
      } finally { box.remove(); } return seen;`), ['||', '||', '||', 'move|move|move', true, 1, true, '0,1,2', 0, '||', '|||enter'], 'pane slides');
    await media('reduce');
    assert.deepEqual(await run(`${panes} const [one, two] = state().spaces.map(item => item.id), seen = []; for (const id of [two, one]) { $('.wb-space[data-space="' + id + '"]').click(); seen.push($('#wbCanvas').getAnimations({ subtree: true }).filter(item => item.effect.getTiming().iterations !== Infinity).length); } return seen;`), [0, 0], 'reduced');
    await media('no-preference');
    console.log(`PASS motion, terminals: a split sends one final size per terminal (${JSON.stringify(withMotion.map(item => item.slice(1)))}) and keeps typing, panes slide or arrive once, the drop mark fades once, a repeated error is one message, held dividers, composition and reduced motion stay still`);
  } finally { manager.resize = resize; }
};
