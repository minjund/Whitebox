'use strict';
// What is selected, removed, closed and counted in the sidebar (SIDE-01, 03, 06,
// 08, 14, 16, 21 of docs/MOTION.md), and that a picture of what is gone disturbs nothing.
module.exports = async function listChecks({ run, media, assert }) {
  const page = body => run(`
    const layers = () => [...document.body.children].filter(item => item.shadowRoot && item.inert), clear = () => until(() => !layers().length, 'pictures gone');
    const light = selector => $(selector).getAnimations({ subtree: true }).filter(item => item.id === 'travel');
    ${body}`);
  // Another terminal: selected in the step of the click, its light comes from the old row.
  const selected = await page(`if (all('#wbSpaces .wb-instance').length < 2) { await WhiteboxWorkspace.createTerminal('row'); await until(() => all('#wbSpaces .wb-instance').length > 1 && !state().busy, 'a second terminal'); } await settled(); const seen = [], rows = () => all('#wbSpaces .wb-instance'), other = rows().find(row => !row.matches('.active')), old = $('.wb-instance.active').getBoundingClientRect(), id = other.dataset.instance;
    other.click(); const row = $('.wb-instance.active'), light1 = light('.wb-instance.active')[0]; seen.push(row.dataset.instance === id, row.getAttribute('aria-current'), Boolean(light1));
    light1.pause(); light1.currentTime = 0; const offset = parseFloat(getComputedStyle(row, '::before').top); seen.push(Math.abs(row.getBoundingClientRect().top + offset - old.top) <= 1); light1.finish(); seen.push(getComputedStyle(row, '::before').top);
    WhiteboxWorkspace.getState(); await settled(); return seen;`);
  assert.deepEqual(selected, [true, 'true', true, true, '0px'], JSON.stringify(selected));

  // A project closes: its rows are gone at once, a picture of them is covered as the next project slides up. Opened again halfway it goes on from there.
  const closed = await page(`const seen = [], toggle = () => all('[data-toggle-project]')[0], shown = () => [...all('.wb-project')[0].querySelectorAll('.wb-instance')].filter(row => row.getClientRects().length).length, count = shown(), clip = node => Math.round(parseFloat(getComputedStyle(node).clipPath.split(' ')[2]));
    toggle().click(); seen.push(count > 0, shown(), layers().length); { const next = all('.wb-project')[1], heading = $('#wbInstances'), offset = node => parseFloat(getComputedStyle(node).translate.split(' ')[1] || 0); for (const node of [next, heading]) { const item = node.getAnimations()[0]; item.pause(); item.currentTime = 90; } seen.push(offset(next) > 0 && Math.abs(offset(next) - offset(heading)) < 1); for (const node of [next, heading]) node.getAnimations()[0].play(); } const copy = layers()[0].shadowRoot.firstElementChild, covering = copy.getAnimations()[0]; covering.pause(); covering.currentTime = 120; const at = clip(copy); covering.play();
    toggle().click(); const rows = $('.wb-project-terminals'), opening = rows.getAnimations()[0]; opening.pause(); opening.currentTime = 0; seen.push(at > 0 && at < 100, Math.abs(clip(rows) - at) <= 2); opening.play(); await clear(); await settled(); seen.push(getComputedStyle($('.wb-project-terminals')).clipPath); return seen;`);
  assert.deepEqual(closed, [true, 0, 1, true, true, true, 'none'], JSON.stringify(closed));

  // Taken away: only the row goes, once. The rows that are gone are put back for a
  // moment to be pictured: nothing may hear of that. The same writes without any
  // motion are the measure, because the browser itself scrolls a list that got shorter.
  const quiet = await page(`const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:260px;height:90px;overflow:auto;z-index:99;background:#fff'; $('.wb-sidebar').append(box);
    const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => true });
    const row = id => '<div class="wb-instance-row"><button class="wb-instance" data-instance="' + id + '" style="height:30px"><span class="wb-instance-copy"><strong>' + id + '</strong></span></button></div>';
    const html = projects => projects.map(([id, ...rows]) => '<section class="wb-project" data-project-id="' + id + '"><div class="wb-space-row"><button data-toggle-project="' + id + '" aria-expanded="true"><i class="wb-icon"></i></button></div><div class="wb-project-terminals"><section class="wb-panel-group" data-drop-panel="' + id + '"><div class="wb-panel-members">' + rows.map(row).join('') + '</div></section></div></section>').join('');
    const kinds = ['scroll', 'focusin', 'focusout', 'focus', 'blur', 'selectionchange', 'resize', 'toggle', 'beforetoggle'];
    const trashRow = id => '<article class="wb-trash-row" data-trash-item="' + id + '" style="height:60px"><div><strong>' + id + '</strong></div><div class="wb-trash-actions"><button data-restore-instance="' + id + '">x</button></div></article>', trashHtml = projects => projects.flatMap(([, ...rows]) => rows.map(trashRow)).join('');
    const play = async (draw, html) => {
      const heard = [], hear = event => { if (!event.target.shadowRoot) heard.push(event.type); }, field = $('#wbProjectSearch'), result = [];
      draw([['p', 'a', 'b', 'c'], ['q', 'd', 'e', 'f']]); field.focus(); field.setSelectionRange(0, 0); box.scrollTop = 40; await frame(); await frame();
      for (const kind of kinds) window.addEventListener(kind, hear, true);
      const sizes = new ResizeObserver(() => heard.push('size')); for (const node of [box, $('.wb-sidebar'), $('#wbCanvas')]) sizes.observe(node); await frame(); await frame(); heard.length = 0;
      for (const next of [[['p', 'a', 'c'], ['q', 'd', 'e', 'f']], [['p', 'a', 'c'], ['q', 'd', 'e']], [['q', 'd', 'e']]]) {
        draw(next); const pictures = layers().length ? layers().at(-1).shadowRoot.children.length : 0; result.push([box.scrollTop, box.innerHTML === html(next), document.activeElement === field, heard.length]); result.pictures = [...result.pictures || [], pictures];
        await frame(); await frame(); result.push([...heard]); heard.length = 0; await clear(); await rest(box); await frame(); result.push([box.scrollTop, box.scrollHeight]); heard.length = 0;
      }
      for (const kind of kinds) window.removeEventListener(kind, hear, true); sizes.disconnect(); return result;
    };
    const plain = html => projects => { box.innerHTML = html(projects); };
    try {
      const sidebar = [await play(plain(html), html), await play(projects => motion.sidebar(box, {}, () => plain(html)(projects)), html)];
      const trash = [await play(plain(trashHtml), trashHtml), await play(projects => motion.list(box, { items: '.wb-trash-row', key: node => node.dataset.trashItem, opened: true }, () => plain(trashHtml)(projects)), trashHtml)];
      return { sidebar, trash, pictures: [sidebar[1].pictures, trash[1].pictures] };
    } finally { box.remove(); }`);
  // The second one that goes is out of view: no picture. The third time a project goes, or two rows of the trash.
  assert.deepEqual(quiet.pictures, [[1, 0, 1], [1, 0, 2]], JSON.stringify(quiet));
  for (const [plain, moved] of [quiet.sidebar, quiet.trash]) {
    assert.deepEqual([...moved], [...plain], 'pictures disturb nothing');
    assert(plain[0][0] === 40 && plain[2][1] > 130, `the list can be scrolled: ${JSON.stringify(plain)}`);
  }

  // Never a terminal: a pane goes at once, whoever asks.
  assert.deepEqual(await page(`return [WhiteboxMotion.leave($('#wbCanvas .wb-pane')), WhiteboxMotion.leave($('#wbCanvas')), layers().length];`), [null, null, 0]);
  // The sidebar goes to its side itself, without a picture; the columns are settled at once and the buttons of the pane, a picture meanwhile, stay.
  assert.deepEqual(await page(`const seen = [], button = $('[data-action=toggle-sidebar]'), x = () => $('#wbCanvas .wb-pane > header button:last-of-type').getBoundingClientRect().right, before = x(); button.click(); seen.push($('.wb-main').getBoundingClientRect().left < 20, layers().length === all('#wbCanvas .wb-pane').length); await clear(); await settled(); seen.push(layers().length, Math.abs(x() - before) < 1.5); button.click(); await settled(); return seen;`), [true, true, 0, true]);
  // Settings: the light goes to the pressed section; a part that is opened grows, closed it shrinks and leaves its picture.
  assert.deepEqual(await page(`const seen = [], nav = name => $('[data-settings-section=' + name + ']'); $('.wb-sidebar-bottom [data-action=settings]').click(); await rest($('#wbSettings')); seen.push(light('.wb-settings-nav').length);
    const from = nav('general').getBoundingClientRect().top; nav('shortcuts').click(); const travel = light('.wb-settings-nav')[0]; travel.pause(); travel.currentTime = 0; seen.push(nav('shortcuts').getAttribute('aria-current'), Math.abs(nav('shortcuts').getBoundingClientRect().top + parseFloat(getComputedStyle(nav('shortcuts'), '::before').top) - from) <= 1, layers().length); travel.play(); await rest($('#wbSettings'));
    nav('general').click(); await rest($('#wbSettings')); const box = $('#wbUpdateNotes'); box.hidden = false; box.open = false; box.querySelector('pre').textContent = 'one, two'; const shut = box.offsetHeight, summary = box.querySelector('summary'); box.scrollIntoView({ block: 'center' });
    summary.click(); await until(() => box.open && moving(box).length > 1, 'opening'); seek(box, 0); seen.push(box.offsetHeight === shut); await rest(box); const full = box.offsetHeight; seen.push(full > shut);
    summary.click(); seen.push(layers().length); await until(() => !box.open && moving(box).length, 'closing'); seek(box, 0); seen.push(box.offsetHeight === full); await rest(box); seen.push(box.offsetHeight === shut, box.getAttribute('style')); box.hidden = true; $('#wbSettingsContent').scrollTop = 0; $('#wbSettings').close(); await rest($('#wbSettings')); await clear(); return seen;`),
  [0, 'page', true, 0, true, true, 1, true, true, null], 'settings');
  // The same words are no news, other ones are; a name is news in another place only.
  assert.deepEqual(await page(`const node = document.createElement('b'); $('.wb-status').append(node); const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => true }), seen = [], count = () => { const now = node.getAnimations().length; node.getAnimations().forEach(item => item.cancel()); return now; };
    try { motion.text(node, 1); seen.push(count()); motion.text(node, 2); seen.push(count(), node.textContent); motion.text(node, 2); seen.push(count()); motion.here(node, 'a'); motion.here(node, 'a'); seen.push(count()); motion.here(node, 'b'); seen.push(count()); return seen; } finally { node.remove(); }`), [0, 1, '2', 0, 0, 1]);

  await media('reduce');
  assert.deepEqual(await page(`const toggle = () => all('[data-toggle-project]')[0]; toggle().click(); const seen = [layers().length]; toggle().click(); const other = all('#wbSpaces .wb-instance').find(row => !row.matches('.active')); other.click(); seen.push(light('.wb-instance.active').length, getComputedStyle($('.wb-instance.active'), '::before').top); return seen;`), [0, 0, '0px']);
  await media('no-preference');
  console.log('PASS motion, lists: the light travels to the selected row, a closed project is covered the way it opened, pictures of what is gone disturb nothing, terminals are never pictured');
};
