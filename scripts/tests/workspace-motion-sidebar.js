'use strict';
// Sidebar rows of docs/MOTION.md (SIDE). See workspace-motion-app.js for the page helpers.
module.exports = async function sidebarChecks({ run, watch, media, assert, win }) {
  // Projects open, close, move by keyboard; the chevron turns; the search and a refresh stay still.
  assert.deepEqual(await run(`await settled(); const seen = [];
    const toggle = () => all('[data-toggle-project]')[0], look = () => ({ projects: playing('.wb-project').join(), panels: playing('.wb-panel-group').join(), rows: playing('.wb-instance-row').join(), chevron: playing('[data-toggle-project] .wb-icon')[0] });
    toggle().click(); seen.push(look()); await settled();
    toggle().click(); seen.push(look()); await settled(); seen.push(look());
    const search = async text => { const played = await began('#wbSpaces *', async () => { $('#wbProjectSearch').value = text; $('#wbProjectSearch').dispatchEvent(new Event('input', { bubbles: true })); await frame(); }); seen.push([all('.wb-project').length, played]); };
    await search('other'); await search('');
    return seen;`), [
    { projects: ',move', panels: '', rows: '', chevron: 'turn 90deg' },
    { projects: ',move', panels: 'enter', rows: '', chevron: 'turn -90deg' },
    { projects: ',', panels: '', rows: '', chevron: '' }, [1, 0], [2, 0]], 'open, close, refresh, search');
  // Closed again halfway: the chevron goes on from the angle it had, and nothing is left behind.
  const turned = await run(`const toggle = () => all('[data-toggle-project]')[0], angle = () => parseFloat(getComputedStyle(toggle().querySelector('.wb-icon')).rotate) || 0;
    const total = () => (toggle().getAttribute('aria-expanded') === 'true' ? 90 : 0) + angle();
    toggle().click(); seek($('#wbSpaces'), 60); const before = total(); toggle().click(); const after = total(); await settled(); return { before, after, end: total(), left: $('#wbSpaces').getAnimations({ subtree: true }).length };`);
  assert(turned.before > 0 && turned.before < 90 && Math.abs(turned.after - turned.before) < 1, `the chevron turns back from where it was: ${JSON.stringify(turned)}`);
  assert.deepEqual([turned.end, turned.left], [90, 0]);
  // The rows of an opened project are uncovered exactly as far as the next project has slid down, also after a redraw halfway.
  const uncovered = await run(`const toggle = () => all('[data-toggle-project]')[0]; toggle().click(); await settled(); toggle().click();
    const edge = () => { const rows = $('.wb-project-terminals'), box = rows.getBoundingClientRect(), hidden = parseFloat(getComputedStyle(rows).clipPath.split(' ')[2]) / 100; return Math.round(box.bottom - box.height * hidden - (all('.wb-project')[1].getBoundingClientRect().top)); };
    const seen = []; seek($('#wbSpaces'), 70); seen.push(edge()); seek($('#wbSpaces'), 130); seen.push(edge()); await settled(); seen.push(getComputedStyle($('.wb-project-terminals')).clipPath, $('.wb-project-terminals').getBoundingClientRect().bottom - all('.wb-project')[1].getBoundingClientRect().top); return seen;`);
  assert(uncovered[2] === 'none' && Math.abs(uncovered[0] - uncovered[3]) <= 2 && Math.abs(uncovered[1] - uncovered[3]) <= 2, JSON.stringify(uncovered));
  // Closing: the edge that covers the rows runs a frame ahead of what slides up over them, never behind it.
  const lead = await run(`const toggle = () => all('[data-toggle-project]')[0]; toggle().click();
    const picture = [...document.body.children].flatMap(item => (item.shadowRoot && item.inert ? item.shadowRoot.getAnimations() : [])).find(item => item.effect.getKeyframes()[0].clipPath);
    const ahead = picture.currentTime - (all('.wb-project')[1].getAnimations()[0].currentTime || 0); await settled(); toggle().click(); await settled(); return ahead;`);
  assert(lead >= 10 && lead <= 30, `the picture of the rows is covered first: ${lead} ms`);
  // A terminal added to a panel in a list: its row shows only as far as the parts below have moved down.
  const added = await run(`const side = $('#wbSpaces'), below = $('.wb-add-project') || $('#wbInstances'), count = all('.wb-instance-row').length;
    const gap = () => { const box = side.getBoundingClientRect(), style = getComputedStyle(side).clipPath, hidden = style === 'none' ? 0 : parseFloat(style.split(' ')[2]); return Math.round(below.getBoundingClientRect().top - (box.bottom - hidden)); };
    const list = $('.wb-panel-group'), extra = list.querySelector('.wb-instance-row').cloneNode(true), still = gap(), motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => true });
    extra.querySelectorAll('[data-instance]').forEach(node => { node.dataset.instance = 'extra'; }); const html = side.innerHTML, seen = [];
    motion.selection($('.wb-sidebar-scroll'), {}, () => motion.sidebar(side, {}, () => { list.append(extra); side.innerHTML = side.innerHTML; }));
    const clip = getComputedStyle(side).clipPath; for (const ms of [0, 70, 130]) { seek($('.wb-sidebar'), ms); seen.push(gap() - still); }
    await rest($('.wb-sidebar')); const end = [gap() - still, getComputedStyle(side).clipPath]; side.innerHTML = html; await settled(); return { clip, seen, end };`);
  assert(/px/u.test(added.clip) && added.seen.every(value => Math.abs(value) <= 2) && added.end[0] === 0 && added.end[1] === 'none', JSON.stringify(added));
  assert.deepEqual(await run(`const seen = [], move = async (id, key) => { const at = $('.wb-space[data-space="' + id + '"]'); at.focus(); at.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true })); };
    const id = state().spaces[0].id; await move(id, 'ArrowDown'); seen.push(state().spaces[1].id === id, playing('.wb-project').join(), document.activeElement.dataset.space === id);
    await settled(); await move(id, 'ArrowUp'); seen.push(state().spaces[0].id === id, playing('.wb-project').join()); await settled(); return seen;`), [true, 'move,move', true, true, 'move,move'], 'reordering by keyboard');
  // The sidebar: the columns settle at once, it slides out and in (workspace-motion-slide.js has the way itself).
  assert.deepEqual(await run(`const seen = [], button = $('[data-action=toggle-sidebar]'), main = () => Math.round($('.wb-main').getBoundingClientRect().left), rest = main();
    button.click(); seen.push(main() < rest, playing('.wb-sidebar').join()); button.click(); seen.push(main() === rest, playing('.wb-sidebar').join());
    await settled(); seen.push(main() === rest, playing('.wb-sidebar').join()); return seen;`), [true, 'move', true, 'move', true, ''], 'sidebar hidden and shown');
  // The update badge arrives once, not with every message.
  const update = value => win.webContents.send('app:update-state', value);
  await run(`$('#wbUpdateBadge').hidden = true;`);
  const badge = await watch(`await until(() => !$('#wbUpdateBadge').hidden, 'update badge'); return playing('#wbUpdateBadge').join();`);
  update({ status: 'available', currentVersion: '2.0.0', latestVersion: '2.0.1' });
  assert.equal(await badge(), 'enter');
  await run('await settled();');
  const again = await watch(`const said = $('#wbUpdateBadge').firstChild; return began('#wbUpdateBadge', () => until(() => $('#wbUpdateBadge').firstChild !== said, 'the badge is written again'));`);
  update({ status: 'available', currentVersion: '2.0.0', latestVersion: '2.0.1' });
  assert.equal(await again(), 0);

  // Marks, badges, the group highlight and the cost: the same markup in a box of its own.
  const fixture = body => run(`const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:260px'; document.querySelector('#terminalWorkspace').append(box);
    let ready = false; const motion = WhiteboxWorkspaceMotion({ root: document.querySelector('#terminalWorkspace'), ready: () => ready });
    const instance = (id, mark = 'idle', badge = '') => '<div class="wb-instance-row' + (badge ? ' has-background' : '') + '"><button class="wb-instance" data-instance="' + id + '"><span class="wb-terminal-state" data-state="' + mark + '"><i></i></span></button>' + (badge ? '<button class="wb-background-badge" data-background-kind="' + badge + '"></button>' : '') + '</div>';
    const project = (id, rows, meta = '1') => '<section class="wb-project" data-project-id="' + id + '"><div class="wb-space-row"><button data-toggle-project="' + id + '" aria-expanded="true"><i class="wb-icon"></i></button><span class="wb-space-meta">' + meta + '</span></div><section class="wb-panel-group" data-drop-panel="panel-' + id + '">' + rows + '</section></section>';
    const draw = html => motion.sidebar(box, {}, () => { box.innerHTML = html; });
    const plays = () => [...box.querySelectorAll('*')].filter(node => node.getAnimations().some(item => item.effect.getTiming().iterations !== Infinity && item.playState === 'running')).map(node => node.classList[0]);
    try { ${body} } finally { box.remove(); }`);
  assert.deepEqual(await fixture(`const seen = []; draw(''); draw(project('p', instance('a'))); seen.push(plays()); // still starting: the first picture
    ready = true; draw(project('p', instance('a'))); seen.push(plays());
    draw(project('p', instance('a', 'working'), '<i class="wb-meta-spin"></i><span class="wb-meta-count">1</span>')); seen.push(plays()); await settled();
    draw(project('p', instance('a', 'working'), '<i class="wb-meta-spin"></i><span class="wb-meta-count">2</span>')); seen.push(plays(), box.querySelector('.wb-meta-spin').getAnimations()[0].startTime);
    draw(project('p', instance('a', 'idle'))); seen.push(plays());
    draw(project('p', instance('a', 'needs-review', 'job'))); seen.push(plays()); await settled();
    draw(project('p', instance('b') + instance('a', 'needs-review', 'job'))); seen.push(plays()); return seen;`),
  [[], [], ['wb-space-meta', 'wb-terminal-state'], ['wb-meta-count'], 0, [], ['wb-terminal-state', 'wb-background-badge'], ['wb-panel-group', 'wb-instance-row', 'wb-instance-row']], 'marks are news once');
  // A new group's highlight goes on after a rebuild, does not arrive a second time and shows no more once it is over.
  const born = await fixture(`ready = true; let bornAt = Date.now(); const list = (name, extra = '') => motion.groups(box, () => bornAt, {}, () => { box.innerHTML = '<div class="wb-side-heading"></div><div class="wb-group-list">' + (name ? '<div class="wb-group-row is-born" data-group-row="g"><span class="wb-group-name">' + name + '</span><small class="wb-group-born">new</small></div>' : '') + extra + '</div>'; });
    list(''); list('one'); const own = () => box.querySelector('.is-born').getAnimations(), first = own().map(item => item.animationName || 'enter'), time = () => Math.max(...own().map(item => item.currentTime));
    await wait(200); list('two'); const again = own().map(item => item.animationName || 'enter'), went = time();
    list('two', '<div class="wb-group-row" data-group-row="h"></div>'); return { first, again, went, other: plays() };`);
  assert(born.first.length && born.first.every(name => /^wb-group-born/u.test(name)) && born.again.join() === born.first.join() && born.went >= 190, JSON.stringify(born));
  // Cost of one rebuild with a full sidebar, and with one past the limit (nothing plays there).
  const cost = await fixture(`ready = true; const many = (projects, rows, last) => Array.from({ length: projects }, (_, index) => project('p' + index, Array.from({ length: rows }, (_, row) => instance(index + '-' + row, row % 3 ? 'idle' : 'working')).join('') + (index === 0 && last ? instance('new') : ''))).join('');
    const time = (projects, rows, drawing) => { const spent = []; for (let turn = 0; turn < 12; turn++) { const html = many(projects, rows, turn % 2); box.offsetHeight; const start = performance.now(); drawing(html); box.offsetHeight; spent.push(performance.now() - start); } return Math.round(spent.sort((a, b) => a - b)[6] * 100) / 100; };
    const plain = html => { box.innerHTML = html; }; const result = {};
    for (const [name, projects, rows] of [['5x4', 5, 4], ['12x8', 12, 8], ['20x12', 20, 12], ['40x20', 40, 20]]) result[name] = { plain: time(projects, rows, plain), motion: time(projects, rows, draw) };
    return result;`);
  console.log(`motion cost per sidebar rebuild, projects x terminals, ms: ${JSON.stringify(cost)}`);
  // 30 ms where the largest list itself takes up to 15 ms to write (a Mac mini: 12), and in proportion on a slower computer.
  const budget = 30 * Math.max(1, cost['40x20'].plain / 15);
  assert(Object.values(cost).every(({ plain, motion }) => motion - plain < budget), `${JSON.stringify(cost)}, allowed ${budget} ms more`);

  await media('reduce');
  assert.deepEqual(await run(`const seen = [], toggle = () => all('[data-toggle-project]')[0]; for (let turn = 0; turn < 2; turn++) { toggle().click(); seen.push(toggle().getAttribute('aria-expanded'), document.querySelector('#wbSpaces').getAnimations({ subtree: true }).length); await frame(); }
    const button = $('[data-action=toggle-sidebar]'); button.click(); button.click(); seen.push(playing('.wb-sidebar').join()); return seen;`), ['false', 0, 'true', 0, ''], 'reduced motion: the final state at once');
  await media('no-preference');
  console.log('PASS motion, sidebar: projects open, close and move, marks and badges arrive once, a refresh, the search and reduced motion stay still, the group highlight goes on after a rebuild');
};
