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
    const play = async draw => {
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
    try { const plain = await play(projects => { box.innerHTML = html(projects); }), moved = await play(projects => motion.sidebar(box, {}, () => { box.innerHTML = html(projects); })); return { plain, moved, pictures: moved.pictures }; } finally { box.remove(); }`);
  assert.deepEqual(quiet.pictures, [1, 0, 1], `the second one is out of view: ${JSON.stringify(quiet)}`); assert.deepEqual(quiet.moved, quiet.plain, 'pictures disturb nothing');
  assert(quiet.plain[0][0] === 40 && quiet.plain[2][1] > 130, `the list can be scrolled: ${JSON.stringify(quiet.plain)}`);

  // Never a terminal: a pane goes at once, whoever asks.
  assert.deepEqual(await page(`return [WhiteboxMotion.leave($('#wbCanvas .wb-pane')), WhiteboxMotion.leave($('#wbCanvas')), layers().length];`), [null, null, 0]);
  // The sidebar goes to its side, the columns are settled at once.
  assert.deepEqual(await page(`const seen = [], button = $('[data-action=toggle-sidebar]'); button.click(); seen.push(getComputedStyle($('.wb-sidebar')).display === 'none' || $('.wb-main').getBoundingClientRect().left < 20, layers().length); await clear(); button.click(); await settled(); return seen;`), [true, 1]);
  await media('reduce');
  assert.deepEqual(await page(`const toggle = () => all('[data-toggle-project]')[0]; toggle().click(); const seen = [layers().length]; toggle().click(); const other = all('#wbSpaces .wb-instance').find(row => !row.matches('.active')); other.click(); seen.push(light('.wb-instance.active').length, getComputedStyle($('.wb-instance.active'), '::before').top); return seen;`), [0, 0, '0px']);
  await media('no-preference');
  console.log('PASS motion, lists: the light travels to the selected row, a closed project is covered the way it opened, pictures of what is gone disturb nothing, terminals are never pictured');
};
