'use strict';
// Dialogs, popovers, settings, trash and buttons, rows DLG, SET, TRASH and BTN of docs/MOTION.md.
const { ipcMain } = require('electron');

module.exports = async function dialogChecks({ run, media, assert, win }) {
  // Settings: arrives, lets go at once when closed, and its picture is gone soon after.
  const look = `const look = node => { const style = getComputedStyle(node); return style.display === 'none' ? 'gone' : Number(style.opacity) === 1 ? 'full' : 'part'; };`;
  assert.deepEqual(await run(`${look} const seen = [], dialog = $('#wbSettings'), opener = $('.wb-sidebar-bottom [data-action=settings]'); opener.focus(); opener.click(); await frame(); seen.push(dialog.open, look(dialog)); await wait(260); seen.push(look(dialog));
    $('#wbSettingsDone button').click(); seen.push(dialog.open, document.activeElement === opener); await frame(); seen.push(look(dialog)); await wait(200); seen.push(look(dialog)); return seen;`), [true, 'part', 'full', false, true, 'part', 'gone'], 'settings open and close');
  assert.deepEqual(await run(`return ['#wbArrange', '#wbSettings', '#wbRemoveProject', '#wbTrash', '#wbReviewList', '#wbStaleSessions', '#wbEmptyTrash', '#wbClose', '#wbBackgroundPopover'].filter(item => !$(item).classList.contains('motion-pop'));`), []);

  // The phone page: read every 5 seconds, written only when it differs.
  let phone = { available: true, enabled: false, state: 'off', ip: '100.64.0.1', user: 'someone' };
  const handle = (name, answer) => { ipcMain.removeHandler(name); ipcMain.handle(name, answer); };
  handle('phone:status', () => phone);
  handle('phone:set-enabled', (_event, value) => { if (value === 'fail') throw new Error('no'); phone = { ...phone, enabled: Boolean(value?.enabled ?? value), state: (value?.enabled ?? value) ? 'on' : 'off', url: 'http://100.64.0.1:7790', qr: '<svg viewBox="0 0 1 1"></svg>' }; return phone; });
  const remote = await run(`const seen = [], section = name => $('[data-settings-section=' + name + ']').click();
    $('.wb-sidebar-bottom [data-action=settings]').click(); seen.push(playing('[data-settings-page]').filter(Boolean).length);
    section('terminal'); seen.push(playing('[data-settings-page=terminal]').join(), $('[data-settings-page=general]').hidden); section('remote'); await until(() => $('#wbRemoteEnabled'), 'phone page');
    seen.push(playing('#wbRemote *').join('')); const row = $('#wbRemote .wb-setting-row'); $('.wb-remote-ssh summary').click(); await frame(); seen.push(playing('.wb-remote-ssh > p').join());
    await wait(200); await WhiteboxRemoteSettings.open($('#wbRemote')); seen.push(row.isConnected, $('.wb-remote-ssh').open); // read again: the same page
    $('#wbRemoteEnabled').click(); await until(() => $('.wb-remote-address'), 'phone page on'); seen.push(playing('.wb-remote-address').join(), playing('#wbRemoteEnabled + span').join().length > 0, $('.wb-remote-ssh').open, $('#wbRemoteEnabled').disabled);
    seen.push(playing('#wbSettingsSaved').join()); await wait(260); seen.push(getComputedStyle($('#wbRemoteEnabled + span')).translate, $('#wbRemote').getAnimations({ subtree: true }).length); return seen;`);
  assert.deepEqual(remote, [0, 'enter', true, '', 'enter,enter,enter,enter', true, true, 'enter', true, true, false, 'enter', '12px', 0], JSON.stringify(remote));
  // Light and dark: everything at once, buttons too.
  assert.deepEqual(await run(`const now = WhiteboxTheme.getTheme(), button = $('.wb-sidebar-bottom [data-action=settings]'), colour = () => getComputedStyle(button).color, before = colour(), seen = [];
    WhiteboxTheme.setTheme(now === 'dark' ? 'light' : 'dark'); const at = colour(); seen.push(at !== before, $('.wb-sidebar').getAnimations({ subtree: true }).filter(item => item.transitionProperty).length, 'themeSwitching' in document.documentElement.dataset); await wait(160); seen.push(colour() === at);
    WhiteboxTheme.setTheme(now); return seen;`), [true, 0, false, true], 'theme change');
  await run(`$('#wbSettings').close(); await wait(200);`);

  // A panel colour: the popover, then the pane fades to it without being taken out.
  const colour = await run(`${look} const seen = [], swatch = $('[data-panel-color]'), pane = $('#wbCanvas .wb-pane.is-selected'); $('#wbCanvas textarea')?.focus(); swatch.click(); const picker = $('.wb-color-picker'); await frame(); seen.push(look(picker)); await wait(220);
    let taken = 0; const watch = new MutationObserver(list => { taken += list.length; }); watch.observe($('#wbCanvas'), { childList: true, subtree: false });
    picker.querySelector('[data-pick-color][aria-pressed=false]').click(); await frame(); seen.push(picker.hidden, taken, playing('.wb-pane').join().includes('border-top-color'), playing('.wb-pane > header').join().includes('background-color')); await wait(200); seen.push(look(picker)); return seen;`);
  assert.deepEqual(colour, ['part', true, 0, true, true, 'gone'], JSON.stringify(colour));

  // The trash: opening is the first picture; a removed row closes up, the last one leaves the empty text.
  const trash = await run(`const seen = [], rows = () => playing('.wb-trash-row').join(), remove = async () => { $('[data-purge-instance]').click(); await until(() => $('#wbClose').open, 'asked'); const left = state().trash.length; $('#wbClose [value=close]').click(); await until(() => state().trash.length === left - 1 && !state().busy, 'deleted'); };
    await WhiteboxWorkspace.trashInstance(all('#wbCanvas .wb-pane')[1].dataset.terminalId); await until(() => state().trash.length === 2 && !state().busy, 'two in the trash');
    $('[data-action=trash]').click(); await frame(); seen.push($('#wbTrash').open, rows()); await wait(260);
    await remove(); seen.push(rows()); await wait(300); await remove(); seen.push(all('.wb-trash-row').length, playing('.wb-trash-empty').join()); $('[data-action=trash-close]').click(); await wait(200); return seen;`);
  assert.deepEqual(trash, [true, ',', 'move', 0, 'enter'], JSON.stringify(trash));

  // Rows of the two lists that need a working AI, by the same helper.
  assert.deepEqual(await run(`const box = document.createElement('ul'); document.querySelector('#terminalWorkspace').append(box); const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => true });
    const draw = (ids, scope, opened = true) => { motion.list(box, { items: 'li', key: node => node.dataset.id, scope, opened }, () => { box.innerHTML = ids.map(id => '<li data-id="' + id + '">' + id + '</li>').join(''); }); return [...box.children].map(node => node.getAnimations().map(kind).join()).join(); };
    try { return [draw(['a'], 1, false), draw(['a', 'b'], 1), draw(['x', 'y'], 2)]; } finally { box.remove(); }`), ['', ',enter', ','], 'opening and another terminal are first pictures');

  // Pressed: a dialog button sinks a little, a row button does not.
  const press = async selector => {
    const at = await run(`const box = $('${selector}').getBoundingClientRect(); return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };`), cdp = win.webContents.debugger;
    const send = (type, held) => cdp.sendCommand('Input.dispatchMouseEvent', { type, ...at, button: held || type === 'mouseReleased' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
    await send('mouseMoved'); await send('mousePressed', true); const scale = await run(`await wait(60); await until(() => !$('${selector}').getAnimations().length, 'pressed'); return getComputedStyle($('${selector}')).scale;`); await send('mouseReleased'); return scale;
  };
  await run(`$('.wb-sidebar-bottom [data-action=settings]').click(); await wait(260);`);
  assert.deepEqual([await press('#wbSettingsDone button'), await press('.wb-project .wb-space')], ['0.97', 'none']);
  await media('reduce');
  assert.deepEqual(await run(`${look} const seen = [], dialog = $('#wbSettings'); $('.wb-sidebar-bottom [data-action=settings]').click(); seen.push(look(dialog)); $('[data-settings-section=remote]').click(); await until(() => $('#wbRemoteEnabled'), 'phone page'); $('#wbRemoteEnabled').click(); await until(() => !$('.wb-remote-address'), 'phone page off');
    seen.push(dialog.getAnimations({ subtree: true }).length, getComputedStyle($('#wbRemoteEnabled + span')).translate); dialog.close(); seen.push(look(dialog)); return seen;`), ['full', 0, '0px', 'gone'], 'reduced');
  assert.equal(await press('.wb-topbar button, .wb-sidebar-bottom button'), 'none');
  await run(`$('#wbSettings').close?.();`);
  await media('no-preference');
  console.log('PASS motion, dialogs: dialogs and popovers arrive and let go at once, the phone page is written only when it changes, light and dark change everywhere together, a colour fades on the pane that stays, trash rows close up, buttons sink, reduced motion shows final states');
};
