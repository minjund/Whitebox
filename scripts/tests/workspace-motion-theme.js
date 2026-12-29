'use strict';
// Light and dark, row SET-15 of docs/MOTION.md: the choice counts at once, the
// look spreads from the control, and the page goes on working below the picture.
module.exports = async function themeChecks({ run, media, assert, win, manager }) {
  const cdp = win.webContents.debugger;
  const theme = body => run(`
    const root = document.documentElement, choice = name => $('#wbSettingsTheme').querySelectorAll('[role=radio]')[['light', 'dark', 'system'].indexOf(name)];
    const hole = () => document.getAnimations().find(item => item.effect.pseudoElement === '::view-transition-old(root)');
    const over = () => until(() => !document.getAnimations().some(item => String(item.effect.pseudoElement).startsWith('::view-transition')) && !('motionSpread' in root.dataset) && root.dataset.theme === WhiteboxTheme.getTheme(), 'the spread is over');
    const hold = ms => { window.themeHold = ms; }, holding = async ms => { hold(ms); const item = await until(hole, 'the circle'); delete window.themeHold; item.pause(); item.currentTime = ms; return item; };
    const middle = () => { const [, right, y, r] = hole().effect.getKeyframes()[1].clipPath.match(/Z ?M ?(-?[\\d.]+) (-?[\\d.]+) ?a ?([\\d.]+)/i).map(Number); return [Math.round(right + r), Math.round(y)]; };
    const point = node => { const rect = node.getBoundingClientRect(); return [Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2)]; };
    ${body}`);
  const press = async ([x, y]) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 }); };
  const key = async (name, code) => { for (const type of ['rawKeyDown', 'keyUp']) await cdp.sendCommand('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }); };
  const sizes = () => JSON.stringify(manager.list().map(({ id, cols, rows }) => [id, cols, rows]));

  // However slow the computer draws, the circle is there to be looked at: it stands still from its first
  // moment (hold), and the guard that gives up the circle after a second is put off. The guard has its own check below.
  await theme(`window.themeTimer = window.setTimeout; window.setTimeout = (call, ms, ...rest) => window.themeTimer.call(window, call, call.name === 'waiting' ? 60000 : ms, ...rest);
    root.animate = function(...args) { const item = Element.prototype.animate.apply(this, args); if (window.themeHold !== undefined && args[1]?.pseudoElement === '::view-transition-old(root)') { item.pause(); item.currentTime = window.themeHold; } return item; };`);
  await theme(`window.themeErrors = []; window.addEventListener('unhandledrejection', window.themeWatch = event => { themeErrors.push(String(event.reason)); });
    WhiteboxTheme.setTheme('dark'); await over(); $('.wb-sidebar-bottom [data-action=settings]').click(); $('[data-settings-section=theme]').click(); await rest($('#wbSettings'));`);
  try {
    const before = sizes();
    // Everything but the look in the step of the press; then page and terminals in one step, buttons without a fade of their own.
    const step = await theme(`const seen = [], button = $('.wb-sidebar-bottom [data-action=settings]'), colour = () => getComputedStyle(button).color, old = colour(), terminals = () => WhiteboxTerminalEngine.workspaceTheme().background;
      window.addEventListener('whitebox:theme-changed', () => { seen.push(root.dataset.theme, terminals(), colour() !== old, $('.wb-sidebar').getAnimations({ subtree: true }).filter(item => item.transitionProperty).length, 'themeSwitching' in root.dataset); }, { once: true });
      WhiteboxTheme.setTheme('light'); seen.push(WhiteboxTheme.getTheme(), WhiteboxTheme.getPreference(), localStorage.getItem('whitebox:theme:v1'), choice('light').getAttribute('aria-checked') || 'later');
      await until(() => root.dataset.theme === 'light', 'light'); const at = colour(); await holding(100); seen.push(middle().join() === [Math.round(innerWidth / 2), Math.round(innerHeight / 2)].join()); hole().play(); await over(); seen.push(colour() === at); return seen;`);
    step.splice(3, 1); // the choice is drawn by React, in this step or the next
    assert.deepEqual(step, ['light', 'light', 'light', 'light', '#ffffff', true, 0, false, true, true], JSON.stringify(step));

    // Pressed with the mouse: from that place. The page below the picture takes clicks, keys and Escape, also outside the circle.
    const dark = await theme(`const [x, y] = point(choice('dark')); hold(60); return [x + 9, y - 5];`); await press(dark); // not its middle
    const live = await theme(`await holding(60); const area = $('#wbSettings'), section = $('[data-settings-section=terminal]'), at = point(section); return { middle: middle(), theme: root.dataset.theme, hit: section.contains(document.elementFromPoint(...at)), at, checked: choice('dark').getAttribute('aria-checked') };`);
    assert(Math.abs(live.middle[0] - dark[0]) <= 1 && Math.abs(live.middle[1] - dark[1]) <= 1, `spreads from the press: ${JSON.stringify([live, dark])}`);
    assert.deepEqual([live.theme, live.hit, live.checked], ['dark', true, 'true']);
    await press(live.at); assert.equal(await theme(`return !$('[data-settings-page=terminal]').hidden && Boolean(hole());`), true, 'a click lands on the page during the spread');
    await press(await theme(`return point($('[data-settings-section=theme]'));`));
    const output = manager.list().find(item => item.pid > 0); manager.write(output.id, 'echo during-the-spread\r');
    await key('Escape', 27); assert.deepEqual(await theme(`const seen = [$('#wbSettings').open, Boolean(hole())]; hole().play(); await over(); return seen;`), [false, true], 'Escape closes the dialog during the spread');
    await run(`await until(() => WhiteboxTerminal.readTerminal('${output.id}').split('during-the-spread').length > 2, 'output of that moment arrives');`);
    assert.equal(sizes(), before, 'no terminal is resized');

    // The keyboard: from the control that has the focus.
    await theme(`$('.wb-sidebar-bottom [data-action=settings]').click(); $('[data-settings-section=theme]').click(); await rest($('#wbSettings')); choice('dark').focus(); hold(60);`); await key('ArrowLeft', 37);
    const keyed = await theme(`await holding(60); const control = document.activeElement; const seen = [middle(), point(control), $('#wbSettingsTheme').contains(control), WhiteboxTheme.getTheme()]; hole().play(); await over(); return seen;`);
    assert.deepEqual([keyed[2], keyed[3]], [true, 'light']); assert(Math.abs(keyed[0][0] - keyed[1][0]) <= 1 && Math.abs(keyed[0][1] - keyed[1][1]) <= 1, JSON.stringify(keyed));

    // Pressed again midway: the circle turns round, and the page has the old look before its picture goes.
    assert.deepEqual(await theme(`const seen = []; WhiteboxTheme.setTheme('dark'); const item = await holding(200); item.play(); WhiteboxTheme.setTheme('light'); seen.push(WhiteboxTheme.getTheme(), root.dataset.theme, hole() === item); await item.finished; seen.push(root.dataset.theme); await over(); seen.push(root.dataset.theme);
      WhiteboxTheme.setTheme('dark'); await holding(200).then(old => old.play()); WhiteboxTheme.setTheme('light'); WhiteboxTheme.setTheme('dark'); await over(); seen.push(root.dataset.theme); return seen;`), ['light', 'dark', true, 'light', 'light', 'dark']);
    // As fast as can be, also before the picture is there, aborted from outside, and failing.
    assert.deepEqual(await theme(`const seen = []; for (const name of ['light', 'dark', 'light']) WhiteboxTheme.setTheme(name); await over(); seen.push(root.dataset.theme);
      for (let index = 0; index < 9; index++) { WhiteboxTheme.setTheme(index % 2 ? 'light' : 'dark'); await wait(index * 7); } await over(); seen.push(root.dataset.theme);
      const start = document.startViewTransition; try {
        document.startViewTransition = callback => { const own = start.call(document, callback); own.skipTransition(); return own; }; WhiteboxTheme.setTheme('light'); await over(); seen.push(root.dataset.theme);
        document.startViewTransition = () => { throw new Error('no'); }; WhiteboxTheme.setTheme('dark'); seen.push(root.dataset.theme);
        document.startViewTransition = undefined; WhiteboxTheme.setTheme('light'); seen.push(root.dataset.theme);
      } finally { delete document.startViewTransition; }
      Object.defineProperty(document, 'hidden', { configurable: true, value: true }); try { WhiteboxTheme.setTheme('dark'); seen.push(root.dataset.theme); } finally { delete document.hidden; }
      return seen;`), ['light', 'dark', 'light', 'dark', 'light', 'dark']);
    // A browser that never gets to draw the picture: the look is there after a second without any frame, after two while
    // frames still come, and the next change works.
    const late = frames => theme(`const start = performance.now(), timer = window.setTimeout, draw = window.requestAnimationFrame, stop = window.cancelAnimationFrame; let end; window.setTimeout = window.themeTimer;
      window.requestAnimationFrame = call => ${frames} ? window.themeTimer.call(window, call, 50) : 0; window.cancelAnimationFrame = id => clearTimeout(id); // frames of this check's own: how fast the computer draws says nothing
      const never = new Promise(() => {}), finished = new Promise(resolve => { end = resolve; }), first = root.dataset.theme, other = first === 'dark' ? 'light' : 'dark';
      document.startViewTransition = () => ({ updateCallbackDone: never, ready: never, finished, skipTransition: () => end() }); try { WhiteboxTheme.setTheme(other); } finally { delete document.startViewTransition; }
      const same = root.dataset.theme === first; try { await until(() => root.dataset.theme === other, 'the look without a picture'); } finally { window.setTimeout = timer; window.requestAnimationFrame = draw; window.cancelAnimationFrame = stop; }
      const after = performance.now() - start; await over(); WhiteboxTheme.setTheme('dark'); await over(); return [same, after, root.dataset.theme];`);
    const without = await late(false), drawing = await late(true);
    assert(without[0] && without[1] >= 990 && without[2] === 'dark', JSON.stringify(without));
    assert(drawing[0] && drawing[1] >= 1990 && drawing[2] === 'dark', JSON.stringify(drawing));
    // A page that stands still for longer than that in the moment of the press (much output) keeps its circle: the
    // picture that comes right after is not given up. Timers that are due run in their order, on any computer.
    assert.deepEqual(await theme(`const timer = window.setTimeout, seen = []; let end, skips = 0; window.setTimeout = window.themeTimer;
      document.startViewTransition = change => { const ready = new Promise(resolve => window.themeTimer.call(window, () => { if (!skips) change(); seen.push(skips, root.dataset.theme); resolve(); }, 1200)); return { ready, updateCallbackDone: ready, finished: new Promise(resolve => { end = resolve; }), skipTransition: () => { skips++; end(); } }; };
      try { WhiteboxTheme.setTheme('light'); const stop = performance.now() + 1300; while (performance.now() < stop); await until(() => seen.length, 'the picture'); await wait(0); seen.push(Boolean(hole())); await over(); return seen; } finally { delete document.startViewTransition; window.setTimeout = timer; WhiteboxTheme.setTheme('dark'); await over(); }`), [0, 'light', true], 'a busy page keeps the circle');
    // The system changes its appearance: from the middle of the window. The same look by another choice plays nothing.
    await theme(`WhiteboxTheme.setTheme('system'); await over();`);
    const system = await run(`return WhiteboxTheme.getTheme();`), other = system === 'dark' ? 'light' : 'dark';
    await theme('hold(60);'); await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }, { name: 'prefers-color-scheme', value: other }] });
    assert.deepEqual(await theme(`await holding(60); await until(() => root.dataset.theme === '${other}', 'follows the system'); const seen = [middle().join() === [Math.round(innerWidth / 2), Math.round(innerHeight / 2)].join(), WhiteboxTheme.getPreference()]; hole().play(); await over();
      let spreads = 0; const start = document.startViewTransition; document.startViewTransition = callback => { spreads++; return start.call(document, callback); }; try { WhiteboxTheme.setTheme('${other}'); await frame(); } finally { delete document.startViewTransition; } seen.push(spreads, WhiteboxTheme.getPreference()); return seen;`), [true, 'system', 0, other]);
    await media('reduce');
    assert.deepEqual(await theme(`const seen = []; for (const name of ['dark', 'light', 'dark']) { WhiteboxTheme.setTheme(name); seen.push(root.dataset.theme); } return seen;`), ['dark', 'light', 'dark'], 'reduced motion: at once');
    await media('no-preference');
    assert.deepEqual(await run(`await wait(0); return [themeErrors, document.documentElement.getAttribute('style')];`), [[], null]);
  } finally {
    await run(`window.removeEventListener('unhandledrejection', window.themeWatch); window.setTimeout = window.themeTimer; delete document.documentElement.animate; delete window.themeHold; if ($('#wbSettings').open) $('#wbSettings').close(); await rest($('#wbSettings'));`).catch(() => {});
  }
};
