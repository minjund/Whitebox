'use strict';
// How the first-run and new-chat screens move, rows WS-24 to WS-27 and CHAT-19 of docs/MOTION.md.
// Real renderer and real PTYs; main's start jobs are the fixture of chat-start-screen.js.
const assert = require('node:assert/strict');
const page = require('./motion-page');

module.exports = async function startMotionChecks({ evaluate, waitFor, manager, win, fixture, reload }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const run = body => evaluate(`(async () => { ${page}
    const $ = selector => document.querySelector('#terminalWorkspace ' + selector), all = selector => [...document.querySelectorAll('#terminalWorkspace ' + selector)];
    const own = node => node.getAnimations().filter(item => !item.transitionProperty && item.playState !== 'finished').length, pictures = () => [...document.body.children].filter(item => item.shadowRoot && item.inert).length;
    const type = text => { const box = $('.wb-chat-start textarea'); box.focus(); box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); };
    const key = (node, name) => node.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    { ${body} } })()`);
  const fresh = async () => {
    await reload(`localStorage.setItem('fixture', '1')`);
    for (const item of manager.list()) { await manager.stop(item.id).catch(() => {}); await manager.close(item.id); }
    await reload(`localStorage.clear(); localStorage.setItem('whitebox:locale:v1', 'ko')`);
    await waitFor(`!WhiteboxWorkspace.getState().busy && Boolean(document.querySelector('#wbCanvas > .wb-chat-start .wb-start-providers input:checked, #wbCanvas > .wb-first-run'))`, 'the first screen');
  };
  // What a person sees in each frame from the sending on: the box and the message, and where.
  const send = text => run(`type('${text}'); const seen = [], place = node => { if (!node?.getClientRects().length) return null; for (let one = node; one; one = one.parentElement) if (Number(getComputedStyle(one).opacity) < .5) return null; const rect = node.getBoundingClientRect(); return [Math.round(rect.left + rect.width / 2), Math.round(rect.top), Math.round(rect.right)]; };
    const look = () => seen.push({ pane: Boolean($('#wbCanvas .wb-pane')), box: place(all('#wbCanvas form.wb-chat-composer').find(node => node.getClientRects().length)), covers: all('#wbCanvas .wb-pane .wb-chat-log').some(node => { const style = getComputedStyle(node); return style.translate !== 'none' && parseFloat(style.translate) !== 0 && !(style.zIndex === '1' && style.backgroundColor === 'rgba(0, 0, 0, 0)'); }), said: place(all('#wbCanvas .wb-chat-bubble').find(node => node.getClientRects().length && node.textContent === '${text}')) });
    look(); key($('.wb-chat-start textarea'), 'Enter'); look(); let last = 0;
    for (const end = performance.now() + 8000; performance.now() < end;) { await tick(); look(); if ($('#wbCanvas .wb-pane') && ++last > 45 && !own($('#wbCanvas .wb-chat-composer'))) break; } return seen;`);
  const checkSent = (seen, name, still) => {
    const said = seen.slice(1);
    assert(said.every(item => item.box && item.said), `${name}: the box and the message are there in every frame: ${JSON.stringify(said.find(item => !item.box || !item.said))}`);
    assert(!said.some(item => item.covers), `${name}: on its way the message is over the box and does not hide it`);
    const opens = seen.findIndex(item => item.pane), last = seen.at(-1);
    assert(opens > 0 && last.box[1] > seen[0].box[1] + 100, `${name}: the chat opened`);
    const travel = Math.abs(seen[opens].box[1] - seen[0].box[1]);
    if (still) assert.equal(seen[opens].box[1], last.box[1], `${name}: in its place at once`);
    else {
      assert(travel < 60, `${name}: the box starts from where it was: ${JSON.stringify([seen[0].box, seen[opens].box])}`);
      assert(Math.abs(seen[opens].said[1] - seen[opens - 1].said[1]) < 60 && Math.abs(seen[opens].said[2] - seen[opens - 1].said[2]) < 160, `${name}: so does the message: ${JSON.stringify([seen[opens - 1].said, seen[opens].said])}`);
    }
  };
  try {
    await media('no-preference');
    await fresh();
    // The fixture with projects starts in the chat; the choice itself is asked in first-run-choice.js.
    // Another AI: the light slides, a control that only this one has comes in, the same choice again plays nothing.
    const pick = `const radio = name => $('.wb-start-providers input[value=' + name + ']'), light = () => $('.wb-start-providers').getAnimations({ subtree: true }).filter(item => item.effect.pseudoElement === '::before' && item.transitionProperty === 'translate').length, came = () => all('.wb-chat-start [data-chat-control]:not([hidden])').filter(own).length;`;
    await run(`${pick} radio('claude').click(); $('.wb-chat-start [data-chat-control=model]').click(); $('.wb-chat-start .wb-chat-menu [data-chat-row=haiku]').click(); await rest($('.wb-chat-start'));`); // no reasoning levels: that control is Codex's alone
    const picked = await run(`${pick} radio('codex').click(); getComputedStyle($('.wb-start-providers'), '::before').translate; const seen = [light(), came() > 0, document.activeElement === $('.wb-chat-start textarea')]; await rest($('.wb-chat-start')); seen.push(getComputedStyle($('.wb-start-providers'), '::before').translate); radio('codex').click(); seen.push(light(), came()); return seen;`);
    assert.deepEqual(picked, [1, true, true, '100%', 0, 0], `choosing an AI: ${JSON.stringify(picked)}`);

    // A menu comes in; closed, it is gone at once for keys, clicks and focus, and its picture fades.
    const menu = `const menu = $('.wb-chat-start .wb-chat-menu'), button = $('.wb-chat-start [data-chat-control=model]');`;
    const menus = await run(`${menu} button.click(); const seen = [own(menu), document.activeElement === menu]; await rest(menu); key(menu, 'ArrowDown'); seen.push(own(menu)); key(menu, 'Escape');
      seen.push(menu.matches(':popover-open'), menu.innerHTML, menu.contains(document.activeElement), pictures()); await until(() => !pictures(), 'the picture of the menu is gone'); return seen;`);
    assert.deepEqual(menus, [1, true, 0, false, '', false, 1], `the menus: ${JSON.stringify(menus)}`);

    // The first message, with the app's first terminal, and the next one.
    checkSent(await send('첫 메시지'), 'the first terminal');
    await waitFor('!WhiteboxWorkspace.getState().busy', 'the first chat');
    await run(`$('#wbSpaces .wb-project-add').click(); await until(() => $('#wbCanvas > .wb-chat-start'), 'the start screen again'); await rest($('#wbCanvas'));`);
    checkSent(await send('다음 메시지'), 'the next terminal');
    await waitFor('!WhiteboxWorkspace.getState().busy', 'the next chat');
    // A new chat: the screen comes in once, part after part; asked for again it stays.
    const again = await run(`$('#wbSpaces .wb-project-add').click(); await until(() => $('#wbCanvas > .wb-chat-start'), 'the start screen again'); const parts = () => all('#wbCanvas .wb-start-body > *').filter(node => node.getClientRects().length && own(node)).length, first = parts(); await rest($('#wbCanvas')); $('#wbSpaces .wb-project-add').click(); await tick(); return [first > 2, parts()];`);
    assert.deepEqual(again, [true, 0], `the start screen: ${JSON.stringify(again)}`);
    // Refused while the box is waiting: it is usable again, with the words in it.
    fixture.failNext({ code: 'START_FAILED' });
    const failed = await run(`type('돌아올 글'); key($('.wb-chat-start textarea'), 'Enter'); const box = $('.wb-start-body'), held = [box.inert, box.hidden]; await until(() => !box.inert, 'the box is back'); return [...held, $('.wb-chat-start').classList.contains('is-sending'), $('.wb-chat-start textarea').value, $('.wb-chat-start .wb-chat-log').hidden];`);
    assert.deepEqual(failed, [true, false, false, '돌아올 글', true], JSON.stringify(failed));

    // Less motion: the same steps, nothing moves.
    await media('reduce');
    await run(`${pick} type(''); radio('claude').click(); await wait(50);`);
    const calm = await run(`${pick} ${menu} radio('codex').click(); getComputedStyle($('.wb-start-providers'), '::before').translate; const seen = [light(), came(), getComputedStyle($('.wb-start-providers'), '::before').translate]; radio('claude').click(); button.click(); seen.push(own(menu)); key(menu, 'Escape'); seen.push(pictures(), menu.matches(':popover-open')); return seen;`);
    assert.deepEqual(calm, [0, 0, '100%', 0, 0, false], `reduced: ${JSON.stringify(calm)}`);
    checkSent(await send('조용한 메시지'), 'reduced', true);
    await media('no-preference');
    console.log('PASS motion, start screen: the box and the message never leave the screen while the first terminal opens, the chosen AI slides, menus come and go, reduced motion stays still');
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
};
