'use strict';
// The main window without an OS title bar: the top row with the path, the view
// switch and light/dark, that the window can still be moved, and that neither
// the window buttons nor the drag strip cover anything that is clicked.
// Real windows on this platform; the Windows and Linux options are checked as
// values only (the caption buttons themselves need Windows).
const assert = require('node:assert/strict');
const page = require('./motion-page');
const windowDrag = require('./window-drag');
const { mainWindowChrome, syncMainWindowChrome } = require('../../src/mainWindowChrome');

function checkOptions() {
  const windows = mainWindowChrome('win32', 'light');
  assert.equal(windows.titleBarStyle, 'hidden');
  assert.equal(windows.titleBarOverlay.color, '#fafbf9');
  assert.equal(mainWindowChrome('win32', 'dark').titleBarOverlay.color, '#080808');
  assert.equal(mainWindowChrome('darwin', 'dark').titleBarStyle, 'hidden');
  assert.deepEqual(mainWindowChrome('linux', 'dark'), {}, 'Linux keeps the frame its desktop draws');
  for (const platform of ['win32', 'darwin', 'linux']) assert.equal('frame' in mainWindowChrome(platform, 'dark'), false, 'the native window stays');
  assert.equal(windows.titleBarOverlay.height, 32, 'Windows caption buttons keep their usual height');
  const painted = [];
  const window = { setTitleBarOverlay: value => painted.push(value.color) };
  for (const platform of ['win32', 'darwin', 'linux']) syncMainWindowChrome(window, platform, 'light');
  assert.deepEqual(painted, ['#fafbf9'], 'a theme change repaints the Windows caption buttons and nothing else');
}

// With the motion of the workspace (docs/MOTION.md): what the sidebar and the
// light/dark buttons set off has to start from where they are.
async function checkMotion({ evaluate, cdp, media }) {
  const run = body => evaluate(`(async () => {
    ${page}
    const $ = selector => document.querySelector('#terminalWorkspace ' + selector), root = document.documentElement;
    const label = name => $(name).getAttribute('aria-label'), pictures = () => [...document.body.children].filter(item => item.shadowRoot && item.inert).length;
    const point = name => { const rect = $(name).getBoundingClientRect(); return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) }; };
    const hole = () => document.getAnimations().find(item => item.effect.pseudoElement === '::view-transition-old(root)');
    ${body}
  })()`);
  const mouse = (type, at) => cdp.sendCommand('Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const click = async (name, held) => {
    const at = await run(`return point('${name}');`);
    await mouse('mouseMoved', at); await mouse('mousePressed', at);
    const scale = held && await run(`await until(() => $('${name}').matches(':active'), 'pressed'); await rest($('${name}')); return getComputedStyle($('${name}')).scale;`);
    await mouse('mouseReleased', at);
    return { at, scale };
  };
  // Runs inside the page: the motions are shorter than a round trip.
  const toggle = `const seen = []; await until(() => !pictures(), 'earlier pictures are gone'); $('.wb-sidebar-hide').focus(); $('.wb-sidebar-hide').click();
    seen.push(moving($('.wb-sidebar')).length > 0, document.activeElement === $('.wb-sidebar-show')); await until(() => !pictures(), 'the pictures are gone'); await rest(document.querySelector('#terminalWorkspace')); seen.push(getComputedStyle($('.wb-sidebar')).display);
    $('.wb-sidebar-show').click(); seen.push(moving($('.wb-sidebar')).length > 0, document.activeElement === $('.wb-sidebar-hide')); await rest($('.wb-sidebar')); return seen;`;
  await media('no-preference');
  assert.deepEqual(await run(toggle), [true, true, 'none', true, true], 'the sidebar slides out and in, the focus goes along at once');
  assert.equal((await click('.wb-sidebar-hide', true)).scale, '0.97', 'an icon button sinks as the others do');
  assert.equal((await click('.wb-sidebar-show', true)).scale, '0.97');
  assert.equal(await run(`await rest($('.wb-sidebar')); return getComputedStyle($('.wb-sidebar')).display !== 'none';`), true);

  // The new look spreads from the light/dark button, at the right of the top row. However late the
  // browser has its picture of the old look, the circle is there to be looked at: the guard that gives it
  // up after a second or two is put off, as in workspace-motion-theme.js, which checks the guard itself.
  await run(`window.themeWas = WhiteboxTheme.getPreference(); window.themeTimer = window.setTimeout; window.setTimeout = (call, ms, ...rest) => window.themeTimer.call(window, call, call.name === 'waiting' ? 60000 : ms, ...rest);
    root.animate = function(...args) { const item = Element.prototype.animate.apply(this, args); if (args[1]?.pseudoElement === '::view-transition-old(root)') { item.pause(); item.currentTime = 60; } return item; };`);
  const theme = await run('return WhiteboxTheme.getTheme();'), { at } = await click('[data-theme-toggle]');
  const middle = await run(`await until(() => WhiteboxTheme.getTheme() !== '${theme}', 'the press reaches the light/dark button'); await until(hole, 'the circle'); const [, right, y, r] = hole().effect.getKeyframes()[1].clipPath.match(/Z ?M ?(-?[\\d.]+) (-?[\\d.]+) ?a ?([\\d.]+)/i).map(Number); const seen = { x: right + r, y }; hole().play(); return seen;`);
  assert(Math.abs(middle.x - at.x) <= 1 && Math.abs(middle.y - at.y) <= 1, `light and dark spread from their button: ${JSON.stringify({ middle, at })}`);
  await run(`delete root.animate; window.setTimeout = window.themeTimer; delete window.themeTimer; await until(() => !hole() && !('motionSpread' in root.dataset), 'the spread is over');`);
  await media('reduce');
  // Restore the fixture preference while preparing the reduced-motion checks.
  await run(`
    const preference = window.themeWas;
    delete window.themeWas;
    WhiteboxTheme.setTheme(preference);
    await until(() => WhiteboxTheme.getPreference() === preference && root.dataset.theme === WhiteboxTheme.getTheme() && !hole() && !('motionSpread' in root.dataset), 'the original theme is restored');
  `);
  assert.deepEqual(await run(toggle), [false, true, 'none', false, true], 'reduced motion: the final state at once, the focus just the same');
}

// Places are read with reduced motion: nothing is on its way while it is measured, and a Windows runner
// without a graphics card, which draws few frames in a second, has fewer to draw. checkMotion has the motion.
module.exports = async function windowChromeChecks({ evaluate, waitFor, win, timeAgain, shot = async () => {} }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  try {
    await media('reduce');
    await checkWindow({ evaluate, waitFor, win, shot, motion: async () => { timeAgain(); await checkMotion({ evaluate, cdp, media }); timeAgain(); } });
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
  console.log('PASS no title bar: top row, window buttons, drag strip, zoom, widths 360-1600, motion of the moved buttons');
};

async function checkWindow({ evaluate, waitFor, win, shot, motion }) {
  checkOptions();
  const settle = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 60))))');
  await evaluate(windowDrag);
  // right: where the strip ends in a layout made up below; otherwise env() says.
  const read = right => evaluate(`(() => {
    const root = document.querySelector('#terminalWorkspace');
    const box = selector => { const node = root.querySelector(selector), r = node?.getBoundingClientRect(); return r && r.width && r.height ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
    const env = document.createElement('div');
    env.style.cssText = 'position:fixed;left:env(titlebar-area-x,0px);width:env(titlebar-area-width,100%);height:env(titlebar-area-height,0px)';
    document.body.append(env); const area = env.getBoundingClientRect(); env.remove();
    const areaRight = ${right ?? 'area.right'};
    const targets = Object.fromEntries(Object.entries({ hide: '.wb-sidebar-hide', show: '.wb-sidebar-show', theme: '[data-theme-toggle]', mode: '.wb-mode-switch', terminalMode: '[data-workspace-mode=terminal]', chatMode: '[data-workspace-mode=chat]',
      leaf: '#wbBreadcrumbLeaf', brand: '.wb-brand img', canvas: '#wbCanvas', status: '.wb-status', gap: '.wb-top-row', line: '.wb-top-line', main: '.wb-main', settings: '[data-action=settings]' }).map(([key, selector]) => [key, box(selector)]));
    return { targets, area: { left: area.left, right: area.right, height: area.height }, width: innerWidth, height: innerHeight,
      stripEnd: document.querySelector('.window-drag').getBoundingClientRect().right,
      overflow: document.documentElement.scrollWidth > innerWidth,
      dragged: Object.entries(targets).filter(([key, r]) => r && !['gap', 'line', 'main', 'brand', 'status'].includes(key) && __dragAt(r.x, r.y)).map(([key]) => key),
      covered: ['hide', 'show', 'theme', 'terminalMode', 'chatMode'].filter(key => { const r = targets[key]; if (!r) return false; const hit = document.elementFromPoint(r.x, r.y); return !hit?.closest('button'); }),
      // Just left of the Windows caption buttons, where the strip ends.
      gapDrag: targets.gap ? __dragAt(Math.min(targets.gap.right, areaRight) - 10, Math.min(6, targets.gap.bottom / 2)) : false,
      // The free place between the path and the view switch, and the lower edge of the row.
      rowDrag: targets.leaf && targets.mode ? [[(targets.leaf.right + targets.mode.left) / 2, targets.mode.y], [targets.line.x, targets.gap.bottom - 2]].map(([x, y]) => __dragAt(x, y)) : [],
      inStatus: root.querySelectorAll('.wb-status :is(button, .wb-breadcrumbs, .wb-mode-switch)').length, inSidebar: root.querySelectorAll('.wb-sidebar [data-theme-toggle]').length };
  })()`);
  // After a change made in the page (a class, a language) one drawn frame shows it all, observers of sizes
  // included; after a new window size `settle` waits longer. One round trip, for a runner that draws slowly.
  const DRAWN = 'await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));';
  const sidebar = shown => evaluate(`(async () => {
    if (document.querySelector('#terminalWorkspace').classList.contains('sidebar-hidden') !== ${shown}) return;
    document.querySelector('${shown ? '.wb-sidebar-show' : '.wb-sidebar-hide'}').click(); ${DRAWN} ${DRAWN} // a container query that reaches the view switch is laid out one frame later
  })()`);
  // Both states at every size, beginning with the one that is there: a change resizes the terminals.
  let open = true;
  const bothStates = () => { open = !open; return [!open, open]; };
  // The middle of the macOS window buttons, which are 14 px high; none where they are not drawn.
  const lights = process.platform === 'darwin' ? win.getWindowButtonPosition().y + 7 : null;
  const verify = (state, shown, label) => {
    const { targets: t, area } = state, why = `${label}: ${JSON.stringify(state)}`;
    assert.equal(Boolean(t.hide), shown, why); assert.equal(Boolean(t.show), !shown, why);
    assert(t.mode && t.leaf && t.theme, `path, view switch and light/dark stay: ${why}`);
    assert.deepEqual([state.inStatus, state.inSidebar], [0, 0], `nothing of the top row is at the bottom: ${why}`);
    assert(t.terminalMode.left >= t.main.left && t.terminalMode.right <= t.chatMode.left + .5 && t.mode.right <= t.theme.left + .5 && t.theme.right <= state.width + .5, `view switch, then light/dark, not cut off: ${why}`);
    assert(t.leaf.left >= (t.show?.right ?? t.main.left) && t.leaf.right <= t.mode.left + .5, `path ends before the view switch: ${why}`);
    for (const key of ['show', 'leaf', 'mode', 'theme']) if (t[key]) assert(t[key].top >= t.gap.top - .5 && t[key].bottom <= t.canvas.top + .5, `${key} is above the terminals: ${why}`);
    // One line with room above it, wherever the window buttons are; a zoomed page keeps to their middle first.
    if (!label.startsWith('zoom')) {
      for (const key of ['show', 'mode', 'theme']) if (t[key]) assert(t[key].top >= 11, `${key} has room above it: ${why}`);
      for (const key of ['show', 'leaf', 'mode']) if (t[key]) assert(Math.abs(t[key].y - t.theme.y) <= 1, `${key} is on one line with light/dark: ${why}`);
      if (area.left && lights) assert(Math.abs(t.theme.y - lights) <= 1, `one line with the window buttons, ${lights}: ${why}`);
      assert(t.canvas.top - t.theme.bottom >= 10, `room between the top row and the terminals: ${why}`);
    }
    assert(t.status.top >= t.canvas.bottom - .5 && t.status.bottom <= state.height + .5, `the status row is below them: ${why}`);
    assert(!state.overflow, `no sideways scroll: ${why}`);
    assert.deepEqual(state.dragged, [], `no control lies under a drag region: ${why}`);
    assert.deepEqual(state.covered, [], `every control receives its click: ${why}`);
    if (area.height) {
      assert(state.gapDrag, `the window can be moved above the terminals: ${why}`);
      assert(t.canvas.top >= area.height - .5, `terminals start below the window buttons: ${why}`);
      assert.deepEqual(state.rowDrag, [true, true], `the free parts of the top row move the window: ${why}`);
      for (const key of ['hide', 'show', 'brand', 'leaf', 'mode', 'theme']) if (t[key]) {
        assert(t[key].top >= area.height - .5 || (t[key].left >= area.left - .5 && t[key].right <= area.right + .5), `${key} clears the window buttons: ${why}`);
      }
    }
    if (area.height) assert(state.stripEnd <= area.right + 1, `the strip stops at the caption buttons: ${why}`);
    if (t.show) assert(t.show.bottom <= t.canvas.top + .5, `the button that shows the sidebar does not cover a terminal: ${why}`);
  };

  assert.equal(await evaluate('document.querySelector(".window-drag").parentElement === document.body'), true, 'the drag strip belongs to the page, not to the script-built workspace');
  assert.equal(await evaluate('!document.querySelector(".wb-top-row, .wb-status").closest("[aria-live]") && !document.querySelector(".wb-top-row [aria-live], .wb-status [aria-live]")'), true, 'a path change is not announced');
  if (process.platform === 'darwin') assert((await read()).area.left > 40, 'macOS reports the place of its window buttons');

  for (const [width, height] of [[1600, 900], [1200, 700], [850, 900], [640, 900], [360, 520]]) {
    win.setContentSize(width, height);
    // A small screen may not take the widest window in full; what it gives is checked as it is.
    await waitFor(width === 1600 ? 'innerWidth > 1400' : `innerWidth === ${width}`, `width ${width}`); await settle();
    for (const shown of bothStates()) {
      await sidebar(shown); verify(await read(), shown, `${width}x${height} ${shown ? 'open' : 'hidden'}`);
      await shot(`${width}-${shown ? 'open' : 'hidden'}`);
    }
  }
  for (const zoom of [0.5, 1.5, 2]) {
    win.setContentSize(1200, 900); win.webContents.setZoomFactor(zoom);
    await waitFor(`innerWidth === ${Math.round(1200 / zoom)}`, `zoom ${zoom}`); await settle();
    for (const shown of bothStates()) { await sidebar(shown); verify(await read(), shown, `zoom ${zoom} ${shown ? 'open' : 'hidden'}`); }
  }
  win.webContents.setZoomFactor(1); win.setContentSize(1450, 900);
  await waitFor('innerWidth === 1450', 'size restored');

  // The settings entry is always readable in full, at the narrowest sidebar too.
  const locale = await evaluate('WhiteboxI18n.getLocale()');
  await sidebar(true);
  for (const width of [1200, 850, 640, 360]) {
    win.setContentSize(width, 700); await waitFor(`innerWidth === ${width}`, `settings entry at ${width}`); await settle();
    for (const language of ['ko', 'en', 'zh-CN']) {
      await evaluate(`(async () => { const select = document.querySelector('#wbLanguage'); select.value = '${language}'; select.dispatchEvent(new Event('change', { bubbles: true })); ${DRAWN} })()`);
      const entry = await evaluate(`(() => {
        const button = document.querySelector('[data-action=settings]'), span = button.querySelector('span'), range = document.createRange(); range.selectNodeContents(span);
        const text = range.getBoundingClientRect(), box = button.getBoundingClientRect();
        return { label: span.textContent, whole: text.left >= box.left && text.right <= box.right + .5 && text.top >= box.top - .5 && text.bottom <= box.bottom + .5 && span.scrollWidth <= span.clientWidth + 1 && getComputedStyle(span).textOverflow !== 'ellipsis' };
      })()`);
      assert(entry.whole, `settings entry at ${width} in ${language}: ${JSON.stringify(entry)}`);
      await shot(`settings-${width}-${language}`);
    }
  }
  await evaluate(`(() => { const select = document.querySelector('#wbLanguage'); select.value = '${locale}'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  win.setContentSize(1450, 900); await waitFor('innerWidth === 1450', 'size restored');

  // The other two places the window buttons can be, laid out here by giving the
  // page the values env() has there: Windows (top right) and no buttons over the
  // page at all (macOS full screen, a Linux frame).
  for (const [name, buttons] of [['windows', 32], ['none', 0]]) {
    await evaluate(`(() => { const root = document.querySelector('#terminalWorkspace'); root.style.setProperty('--wb-buttons-left', '0px'); root.style.setProperty('--wb-buttons-right', '${buttons ? 138 : 0}px'); root.style.setProperty('--wb-buttons-height', '${buttons}px'); const strip = document.querySelector('.window-drag'); strip.style.height = '${buttons}px'; strip.style.width = '${buttons ? 'calc(100vw - 138px)' : '100vw'}'; })()`);
    for (const width of [1200, 640, 360]) {
      win.setContentSize(width, 700); await waitFor(`innerWidth === ${width}`, `${name} ${width}`); await settle();
      for (const shown of bothStates()) {
        await sidebar(shown);
        const right = buttons ? width - 138 : width, state = await read(right); state.area = { left: 0, right, height: buttons };
        verify(state, shown, `${name} ${width} ${shown ? 'open' : 'hidden'}`);
        assert(state.targets.brand === null || state.targets.brand.top < 32, 'without macOS buttons the logo keeps the top of the sidebar');
        if (!buttons) assert.equal(await evaluate('__dragAt(innerWidth - 20, 4)'), false, 'a window with its own frame (or full screen) keeps no drag strip');
        await shot(`${name}-${width}-${shown ? 'open' : 'hidden'}`);
      }
    }
  }
  await evaluate("(() => { document.querySelector('#terminalWorkspace').removeAttribute('style'); document.querySelector('.window-drag').removeAttribute('style'); })()");
  win.setContentSize(1450, 900); await waitFor('innerWidth === 1450', 'size restored');

  // Keyboard: the pressed button leaves with the sidebar, focus goes to its other half.
  await sidebar(true);
  await evaluate("document.querySelector('.wb-sidebar-hide').focus(); document.activeElement.click()");
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), await evaluate("WhiteboxWorkspaceI18n.t('사이드바 펼치기')"));
  await evaluate('document.activeElement.click()');
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), await evaluate("WhiteboxWorkspaceI18n.t('사이드바 접기')"));

  await motion();

  // A terminal keeps the Tab key, so the top row has to come before it.
  for (const [shown, from] of [[true, '[data-action=settings]'], [false, '.wb-sidebar-show']]) {
    await sidebar(shown);
    await evaluate(`document.querySelector('${from}').focus()`);
    const seen = [];
    // The update badge may come in between.
    while (seen.length < 5 && !String(seen.at(-1)).includes('wb-theme-button')) {
      for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Tab' });
      await settle();
      seen.push(await evaluate("document.activeElement.dataset.workspaceMode || document.activeElement.id || document.activeElement.className"));
    }
    assert(seen.includes('terminal') && String(seen.at(-1)).includes('wb-theme-button'), `Tab reaches the view switch, then light/dark, with the sidebar ${shown ? 'open' : 'hidden'}: ${seen}`);
  }
  await sidebar(true);

  // The path can always be read in full, however short the row cuts it.
  const path = await evaluate(`(() => { const p = document.querySelector('#wbBreadcrumbProject'), l = document.querySelector('#wbBreadcrumbLeaf'); return { want: p.textContent + ' / ' + l.textContent, got: [p.title, l.title] }; })()`);
  assert.deepEqual(path.got, [path.want, path.want]);

  // The new-chat screen takes the place of the terminals: below the top row, which stays as it was.
  await evaluate("document.querySelector('[data-workspace-mode=chat]').click()");
  await waitFor("document.querySelector('#wbCanvas .wb-chat-start')", 'the new-chat screen');
  for (const width of [1200, 360]) {
    win.setContentSize(width, 520); await waitFor(`innerWidth === ${width}`, `new chat at ${width}`); await settle();
    for (const shown of bothStates()) {
      await sidebar(shown); verify(await read(), shown, `new chat ${width} ${shown ? 'open' : 'hidden'}`);
      const reach = await evaluate("__reach('#wbCanvas .wb-chat-start')");
      assert(reach.count >= 3 && !reach.missed.length, `new chat ${width}: ${JSON.stringify(reach)}`);
      await shot(`chat-${width}-${shown ? 'open' : 'hidden'}`);
    }
  }
  assert.equal(await evaluate("document.querySelector('#wbBreadcrumbLeaf').textContent"), await evaluate("WhiteboxWorkspaceI18n.t('새 채팅')"), 'the path names the new chat');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.wb-top-row [data-workspace-mode]')].map(node => [node.dataset.workspaceMode, node.disabled, node.getAttribute('aria-pressed')])"), [['terminal', false, 'false'], ['chat', false, 'true']]);
  await sidebar(true); win.setContentSize(1450, 900); await waitFor('innerWidth === 1450', 'size restored');
  await evaluate("document.querySelector('[data-workspace-mode=terminal]').click()");
  await waitFor("!document.querySelector('#wbCanvas .wb-chat-start') && document.querySelector('#wbCanvas .wb-pane')", 'back to the terminals');

  // Dialogs and popups over the strip get their clicks, and so does the strip beside an open popup.
  if ((await read()).area.height) {
    // Settings is modal: its heading and what is left of the strip still move the window, and nothing in it that is pressed does.
    for (const [width, height] of [[1200, 800], [700, 520], [360, 520]]) {
      win.setContentSize(width, height); await waitFor(`innerWidth === ${width}`, `settings at ${width}`);
      await evaluate("document.querySelector('#wbSettings').open || document.querySelector('[data-action=settings]').click()"); await settle();
      const seen = await evaluate(`(() => {
        const box = selector => document.querySelector('#wbSettings ' + selector).getBoundingClientRect(), header = box('.wb-settings-header'), title = box('#wbSettingsTitle'), close = box('#wbSettingsClose button'), icon = box('#wbSettingsClose svg');
        const at = (x, y) => __dragAt(x, y), middle = r => at(r.left + r.width / 2, r.top + r.height / 2);
        const hit = document.elementFromPoint(close.left + 2, close.top + close.height / 2);
        return { heading: [at((title.right + close.left) / 2, header.top + 4), at((title.right + close.left) / 2, header.bottom - 4), middle(title)], strip: at(innerWidth / 2, 4),
          pressed: [...document.querySelectorAll('#wbSettings :is(button, input, select, summary, #wbSettingsContent, .wb-settings-footer)')].filter(node => node.getClientRects().length && middle(node.getBoundingClientRect())).length,
          close: Boolean(hit?.closest('#wbSettingsClose')) && ![2, close.width / 2, close.width - 2].some(x => at(close.left + x, close.top + close.height / 2)),
          off: [icon.left + icon.width / 2 - close.left - close.width / 2, icon.top + icon.height / 2 - close.top - close.height / 2].some(value => Math.abs(value) > 0.5) };
      })()`);
      assert.deepEqual(seen, { heading: [true, true, true], strip: true, pressed: 0, close: true, off: false }, `Settings at ${width}`);
    }
    await evaluate("document.querySelector('#wbSettings').close()");
    win.setContentSize(1450, 900); await waitFor('innerWidth === 1450', 'size restored');
    assert.equal(await evaluate('__dragAt(900, 8)'), true);
    await evaluate("document.querySelector('[data-action=next-review]').click()"); await settle();
    assert.equal(await evaluate("document.querySelector('#wbReviewList').open && __dragAt(900, 8)"), false, 'a click above the terminals reaches the page while a popup is open');
    await evaluate("document.elementFromPoint(900, 8).click()");
    assert.equal(await evaluate("document.querySelector('#wbReviewList').open"), false, 'and closes it');
    assert.equal(await evaluate('__dragAt(900, 8)'), true, 'then the strip moves the window again');
  }
}
