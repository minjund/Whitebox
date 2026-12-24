'use strict';
// renderer/motion.js and the classes of motion.css in the real workspace page.
const assert = require('node:assert/strict');

module.exports = async function motionChecks({ evaluate, win }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const run = body => evaluate(`(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const M = window.WhiteboxMotion, box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:300px';
    document.querySelector('#terminalWorkspace').append(box);
    const options = { items: '[data-k]', key: node => node.dataset.k };
    const row = (key, inner = '') => '<div data-k="' + key + '" style="min-height:20px">' + inner + '</div>';
    const draw = (keys, extra = {}) => M.update(box, { ...options, ...extra }, () => { box.innerHTML = keys.map(key => row(key)).join(''); return keys.length; });
    const node = key => box.querySelector('[data-k="' + key + '"]');
    const moves = () => Object.fromEntries([...box.querySelectorAll('[data-k]')].map(item => [item.dataset.k, item.getAnimations().map(animation => animation.effect.getKeyframes()[0]).map(first => first.opacity === '0' ? 'enter' : first.translate)[0]]).filter(([, kind]) => kind));
    try { ${body} } finally { box.remove(); }
  })()`);
  try {
    await media('no-preference');
    // What plays, and that a refresh does not play it again.
    assert.deepEqual(await run(`const seen = [];
      seen.push(draw(['a', 'b', 'c']), moves());           // the first picture
      draw(['a', 'b', 'c']); seen.push(moves());             // a refresh
      draw(['a', 'n', 'b', 'c']); seen.push(moves(), box.innerHTML.includes('class=') || box.innerHTML.includes('translate')); // one added
      await wait(300); draw(['a', 'n', 'b', 'c']); seen.push(moves()); // a refresh after it
      draw(['a', 'c']); seen.push(moves());                  // two removed: gone at once, the rest closes up
      await wait(300); draw(['c', 'a']); seen.push(moves());  // reordered
      await wait(300); draw(['x', 'y'], { scope: 'other' }); seen.push(moves()); // another list
      draw(['x', 'y', 'z'], { scope: 'other', quiet: true }); seen.push(moves()); // not to be shown
      return seen;`), [3, {}, {}, { n: 'enter', b: '0px -20px', c: '0px -20px' }, false, {}, { c: '0px 40px' }, { c: '0px 20px', a: '0px -20px' }, {}, {}]);
    assert.deepEqual(await run(`draw(['a']); draw(['a', 'l', 'm'], { from: item => item.dataset.k === 'l' ? 'left' : 'none' }); return ['l', 'm'].map(key => node(key).getAnimations()[0].effect.getKeyframes()[0].translate || 'fade');`), ['-6px', 'fade']);
    // Interrupted: a rebuild in the middle goes on from there, and rapid repeats end right with nothing left over.
    const interrupted = await run(`draw(['a', 'b']); draw(['n', 'a', 'b']); await wait(80);
      const before = { opacity: Number(getComputedStyle(node('n')).opacity), top: node('a').getBoundingClientRect().top };
      draw(['n', 'a', 'b']);
      const after = { opacity: Number(getComputedStyle(node('n')).opacity), top: node('a').getBoundingClientRect().top };
      for (let index = 0; index < 12; index++) { draw(index % 2 ? ['a', 'b', 'n'] : ['b', 'a']); await wait(15); }
      await wait(320);
      return { before, after, end: [...box.children].map(item => [item.dataset.k, item.getBoundingClientRect().top]), left: box.getAnimations({ subtree: true }).length, style: node('a').getAttribute('style') };`);
    assert(interrupted.before.opacity > 0.2 && interrupted.before.opacity < 1, JSON.stringify(interrupted));
    assert(Math.abs(interrupted.after.opacity - interrupted.before.opacity) < 0.12, `an arrival goes on across a rebuild: ${JSON.stringify(interrupted)}`);
    assert(Math.abs(interrupted.after.top - interrupted.before.top) <= 1, `a move goes on from where it was: ${JSON.stringify(interrupted)}`);
    assert.deepEqual([interrupted.end, interrupted.left, interrupted.style], [[['a', 0], ['b', 20], ['n', 40]], 0, 'min-height:20px']);
    // Nested items: rows ride along with their panel, a section opened from hidden arrives, its rows only once.
    assert.deepEqual(await run(`const nested = (top, hidden) => M.update(box, options, () => { box.innerHTML = (top ? row('t') : '') + row('p', '<b style="display:block;height:20px"></b><div ' + (hidden ? 'hidden' : '') + '>' + row('p1', row('p1a')) + '</div>') + row('q', row('q1')); });
      const seen = []; nested(false, true); nested(true, true); seen.push(moves()); await wait(300); nested(true, false); seen.push(moves()); return seen;`),
    [{ t: 'enter', p: '0px -20px', q: '0px -20px' }, { p1: 'enter', q: '0px -20px' }]);
    // The write always happens, and its own failure is not hidden.
    assert.deepEqual(await run(`let error = ''; draw(['a']); try { M.update(box, options, () => { throw new Error('mine'); }); } catch (caught) { error = caught.message; }
      M.update(box, { items: '[data-k]', key: () => { throw new Error('motion'); } }, () => { box.textContent = 'written'; }); return [error, box.textContent];`), ['mine', 'written']);
    // Arrivals at the end of a log; its past and older rows loaded above are not arrivals.
    assert.deepEqual(await run(`const fresh = M.arrivals(); return [fresh('one', ['a', 'b']), fresh('one', ['a', 'b']), fresh('one', ['z', 'a', 'b', 'c']), fresh('two', ['x']), fresh('one', ['b', 'c', 'd', 'e']), fresh('new', []), fresh('new', ['f'])];`),
      [[], [], ['c'], [], ['d', 'e'], [], ['f']]);
    // A spinner written again keeps its beat.
    assert.deepEqual(await run(`const spin = () => { box.innerHTML = '<i class="wb-meta-spin"></i>'; M.keepBeat(box); return box.firstChild.getAnimations()[0].startTime; }; const first = spin(); await wait(60); return [first, spin()];`), [0, 0]);
    // Many spinners cost next to nothing (reading and setting them in turn once took 1.5 s for these).
    const beat = await run(`box.innerHTML = '<p><i class="wb-meta-spin"></i></p>'.repeat(270); box.offsetHeight; const start = performance.now(); M.keepBeat(box); return performance.now() - start;`);
    assert(beat < 60, `270 spinners took ${beat} ms`);
    // <details>: opened by the person, not by a rebuild (the workspace watches its whole page).
    assert.deepEqual(await run(`box.innerHTML = '<details><summary>s</summary><p>text</p></details>'; const text = () => box.querySelector('p').getAnimations().length;
      box.querySelector('summary').click(); await frame(); const opened = text(); box.innerHTML = '<details open><summary>s</summary><p>text</p></details>'; await frame(); return [opened, text()];`), [1, 0]);
    // A popover and a dialog that stay in the page: closing lets go of clicks and focus at once.
    const pop = body => run(`box.innerHTML = '<button data-under style="position:absolute;inset:0;height:80px"></button><div class="motion-pop" hidden style="position:absolute;inset:0;height:80px"></div><dialog class="motion-pop">d</dialog>';
      const [under, menu, dialog] = box.children, state = item => { const style = getComputedStyle(item); return [style.display === 'none' ? 'gone' : 'shown', Number(style.opacity) === 1 ? 'full' : 'part']; };
      ${body}`);
    assert.deepEqual(await pop(`const seen = []; menu.hidden = false; seen.push(menu.offsetHeight); await frame(); seen.push(state(menu)[0]); await wait(260); seen.push(state(menu));
      menu.hidden = true; await frame(); seen.push(state(menu)[0], document.elementFromPoint(10, 10) === under); await wait(200); seen.push(state(menu)[0]);
      for (let index = 0; index < 9; index++) { menu.hidden = !menu.hidden; await wait(15); } await wait(260); seen.push(state(menu));
      under.focus(); dialog.showModal(); await wait(260); const at = dialog.getBoundingClientRect(), hit = () => document.elementFromPoint(at.x + 3, at.y + 3) === dialog; seen.push(hit()); dialog.close(); const focused = document.activeElement === under; await frame(); seen.push(focused, state(dialog)[0], hit()); await wait(200); seen.push(state(dialog)[0]); return seen;`),
    [80, 'shown', ['shown', 'full'], 'shown', true, 'gone', ['shown', 'full'], true, true, 'shown', false, 'gone']);
    // Reduced motion: the final picture at once, everywhere; only the hover wait stays.
    await media('reduce');
    assert.deepEqual(await run(`draw(['a', 'b']); draw(['n', 'b', 'a']); return [M.reduced(), moves(), M.enter(node('n')), getComputedStyle(document.documentElement).getPropertyValue('--motion-hover-wait').trim()];`), [true, {}, null, '350ms']);
    assert.deepEqual(await pop(`const seen = []; menu.hidden = false; seen.push(state(menu)); menu.hidden = true; seen.push(state(menu)[0]); dialog.showModal(); seen.push(state(dialog), getComputedStyle(dialog, '::backdrop').opacity); dialog.close(); seen.push(state(dialog)[0]); return seen;`),
      [['shown', 'full'], 'gone', ['shown', 'full'], '1', 'gone']);
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
  console.log('PASS motion: only real changes play, a refresh or an interruption never restarts them, closing lets go at once, reduced motion shows final states');
};
