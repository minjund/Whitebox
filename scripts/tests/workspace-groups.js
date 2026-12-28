'use strict';
// Named groups in the real renderer: every screen split is a group. Dragging a
// terminal onto the screen makes "그룹 N" with its name open for editing; a
// named group survives switching and reload and reopens its split; an unnamed
// group disappears when its split is hidden down to one terminal; ungrouping
// keeps every terminal and panel; a sidebar terminal opens alone and the group
// brings the split back; splits saved before groups are named once on load.
const assert = require('node:assert/strict');

function lit(value) {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError('JavaScript 리터럴로 직렬화할 수 없는 값입니다.');
  return serialized.replace(/[<>/\u2028\u2029]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

module.exports = async function groupChecks({ evaluate, waitFor, win, manager }) {
  const activeId = () => evaluate('WhiteboxWorkspace.getState().activeId');
  const visible = () => evaluate('[...document.querySelectorAll("#wbCanvas .wb-pane")].map(node => node.dataset.terminalId)');
  const rows = () => evaluate('[...document.querySelectorAll("#wbGroups .wb-group-row")].map(row => ({ name: row.querySelector("strong")?.textContent || row.querySelector("input")?.value || "", active: row.classList.contains("active"), editing: Boolean(row.querySelector("input")) }))');
  const identities = () => manager.list().map(({ id, pid, creationId }) => ({ id, pid, creationId })).sort((a, b) => a.id.localeCompare(b.id));
  const drag = (id, selector, x, y) => evaluate(`(() => {
    const source = document.querySelector('[data-instance=' + ${lit(JSON.stringify(id))} + ']');
    const target = document.querySelector(${lit(selector)});
    const transfer = new DataTransfer();
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    const rect = target.getBoundingClientRect();
    const event = type => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: rect.left + rect.width * ${x}, clientY: rect.top + rect.height * ${y} });
    const accepted = !target.dispatchEvent(event('dragover'));
    target.dispatchEvent(event('drop'));
    source.dispatchEvent(event('dragend'));
    return accepted;
  })()`);
  const pane = id => `#wbCanvas [data-terminal-id=${JSON.stringify(id)}]`;
  const typeName = (value, key) => evaluate(`(() => { const input = document.querySelector('#wbGroups input[data-group-name]'); input.value = ${lit(value)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ${lit(key)}, bubbles: true, cancelable: true })); })()`);

  const locale = await evaluate('document.documentElement.dataset.locale || "ko"');
  const numbered = n => `${locale === 'en' ? 'Group' : locale === 'zh-CN' ? '分组' : '그룹'} ${n}`;
  const first = await activeId();
  assert(first, 'fixture starts with a project terminal');
  await evaluate('document.querySelector("[data-new-panel]").click()');
  await waitFor(`WhiteboxWorkspace.getState().activeId && WhiteboxWorkspace.getState().activeId !== ${lit(first)} && !WhiteboxWorkspace.getState().busy`, 'second panel');
  const second = await activeId();
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(first))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([first]))}`, 'first panel alone');
  assert.equal(await evaluate('document.querySelector("#wbGroups").hidden'), true, 'one panel on screen is not a group');

  // 0. One terminal dropped on the group section makes a group by hand: the
  //    "새 그룹" row shows only while dragging, the name opens, it survives
  //    another screen and a reload, and dropping it again makes no second one.
  const display = selector => evaluate(`getComputedStyle(document.querySelector(${lit(selector)})).display`);
  assert.equal(await display('#wbGroups'), 'none', 'no group section without a drag');
  // A press lands on what is seen there: measure once nothing in the sidebar slides any more.
  const still = () => waitFor(`!document.querySelector('.wb-sidebar').getAnimations({ subtree: true }).some(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity)`, 'sidebar at rest');
  const at = async selector => await still() || evaluate(`(() => { const r = document.querySelector(${lit(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const start = await at(`[data-instance=${JSON.stringify(second)}]`);
  win.webContents.debugger.attach('1.3');
  try {
    const mouse = params => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', params);
    await mouse({ type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1 });
    await mouse({ type: 'mouseMoved', x: start.x + 20, y: start.y, button: 'left', buttons: 1 });
    assert(await evaluate('document.querySelector("#wbGroups .wb-group-new").offsetHeight') > 0, 'a drag shows where to drop for a new group');
    const spot = await at('#wbGroups .wb-group-new');
    for (let step = 1; step <= 8; step++) await mouse({ type: 'mouseMoved', x: start.x + 20 + (spot.x - start.x - 20) * step / 8, y: start.y + (spot.y - start.y) * step / 8, button: 'left', buttons: 1 });
    const over = await evaluate(`(() => { const row = document.querySelector('#wbGroups .wb-group-new'), hit = document.elementFromPoint(${spot.x}, ${spot.y}); return { direction: row.dataset.dropDirection || '', hit: hit && (hit.id || hit.className), rect: JSON.stringify(row.getBoundingClientRect()) }; })()`);
    assert.equal(over.direction, 'make', `the row takes the drop ${JSON.stringify({ over, spot, start })}`);
    await mouse({ type: 'mouseReleased', ...spot, button: 'left', buttons: 0, clickCount: 1 });
  } finally { win.webContents.debugger.detach(); }
  await waitFor(`Boolean(document.querySelector('#wbGroups input[data-group-name]'))`, 'one terminal becomes a group with its name open');
  assert.deepEqual(await rows(), [{ name: numbered(1), active: true, editing: true }]);
  assert.deepEqual(await visible(), [second], 'the group shows its one terminal');
  await typeName(numbered(1), 'Escape');
  assert.equal(await display('#wbGroups .wb-group-new'), 'none', 'the drop row leaves with the drag');
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(first))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([first]))}`, 'another terminal alone');
  assert.deepEqual(await rows(), [{ name: numbered(1), active: false, editing: false }], 'an unnamed one-terminal group made by hand stays');
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace) && Boolean(document.querySelector("#wbGroups strong"))', 'the one-terminal group after reload', 15000);
  await evaluate('document.querySelector("#wbGroups [data-group-open]").click()');
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([second]))}`, 'the group brings its terminal back');
  assert.equal(await drag(second, '#wbGroups .wb-group-new', .5, .5), true);
  assert.equal((await rows()).length, 1, 'the same terminal makes no second group');
  // A terminal dropped on that group joins it; hidden again, the group keeps one.
  assert.equal(await drag(first, '#wbGroups .wb-group-row', .5, .5), true);
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2`, 'a terminal joins the one-terminal group');
  assert.equal((await rows()).length, 1, 'joining makes no second group');
  await evaluate(`document.querySelector(${lit(`${pane(first)} [data-hide-terminal]`)}).click()`);
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 1`, 'back to one terminal');
  assert.equal((await rows()).length, 1, 'a group made by hand keeps its last terminal');
  // With real presses: the ⋯ menu hangs over the project list, so its
  // "그룹 없애기" must be what lies under the pointer there, and its click must land.
  win.webContents.debugger.attach('1.3');
  try {
    const mouse = params => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', params);
    const press = async point => { await mouse({ type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 }); await mouse({ type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 }); };
    await press(await at('#wbGroups [data-group-menu]'));
    await waitFor(`Boolean(document.querySelector('#wbGroups [data-group-dissolve]'))`, 'a press on ⋯ opens the group menu');
    const item = await at('#wbGroups [data-group-dissolve]');
    assert.equal(await evaluate(`Boolean(document.elementFromPoint(${item.x}, ${item.y})?.closest('[data-group-dissolve]'))`), true, '"그룹 없애기" is on top of the project list under it');
    await press(item);
  } finally { win.webContents.debugger.detach(); }
  await waitFor(`document.querySelector('#wbGroups').hidden`, 'removing it keeps the terminal');
  // The save after removing waits while the screen settles: let it land before
  // the number is reset, or the reload's flush writes the old number back.
  await waitFor(`JSON.parse(localStorage.getItem('whitebox:workspace:v2') || '{}').groups?.groups?.length === 0`, 'the removal is saved');
  await evaluate(`(() => { const state = JSON.parse(localStorage.getItem('whitebox:workspace:v2')); state.groups.nextNumber = 1; localStorage.setItem('whitebox:workspace:v2', JSON.stringify(state)); })()`);
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace) && Boolean(WhiteboxWorkspace.getState().activeId)', 'fixture reset', 15000);
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(first))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([first]))}`, 'first panel alone again');
  console.log('PASS groups: one terminal dropped on the group section makes a group that stays, joins and goes on request');

  const before = identities();
  // 1. Dragging the other panel's terminal beside it makes "그룹 1", name open.
  assert.equal(await drag(second, pane(first), .85, .5), true);
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2`, 'mixed split');
  await waitFor(`!document.querySelector('#wbGroups').hidden && document.activeElement === document.querySelector('#wbGroups input[data-group-name]')`, 'a group appears with its name open for editing');
  // The born effect animates, or with reduced motion (CI runners) stays a still highlight.
  const born = await evaluate(`(() => { const row = document.querySelector('#wbGroups .wb-group-row'), style = getComputedStyle(row);
    return { born: row.classList.contains('is-born'), reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, animation: style.animationName, background: style.backgroundColor, count: getComputedStyle(row.querySelector('.wb-group-copy small')).display }; })()`);
  assert(born.born && (born.reduced ? born.animation === 'none' && born.background !== 'rgba(0, 0, 0, 0)' : born.animation === 'wb-group-born'), `a group made by a split arrives with the born effect: ${JSON.stringify(born)}`);
  assert.equal(born.count, 'none', 'its label takes the place of the count');
  assert.deepEqual(await rows(), [{ name: numbered(1), active: true, editing: true }]);
  await typeName('결제 작업', 'Enter');
  await waitFor(`document.querySelector('#wbGroups strong')?.textContent === '결제 작업'`, 'the typed name is kept');
  assert.equal(await evaluate('document.querySelector("#wbBreadcrumbProject").textContent'), '결제 작업', 'the top path names the group');
  // A further drop only changes the split; no second group.
  assert.equal(await drag(second, pane(first), .5, .9), true);
  await waitFor(`WhiteboxWorkspace.getState().spaces[0].viewLayout?.axis === 'column'`, 'restacked split');
  assert.equal((await rows()).length, 1, 'changing the split keeps the same group');

  // 2. Another screen (a new panel) is not the group; reopening restores its split; it survives reload.
  await evaluate('document.querySelector("[data-new-panel]").click()');
  await waitFor(`![${lit(first)}, ${lit(second)}].includes(WhiteboxWorkspace.getState().activeId) && !WhiteboxWorkspace.getState().busy`, 'third panel');
  const third = await activeId();
  await waitFor(`!document.querySelector('#wbGroups .wb-group-row').classList.contains('active')`, 'another screen is not the group');
  await evaluate('document.querySelector("#wbGroups [data-group-open]").click()');
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2 && document.querySelector('#wbGroups .wb-group-row').classList.contains('active')`, 'the group reopens its split');
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace) && Boolean(document.querySelector("#wbGroups strong"))', 'groups after reload', 15000);
  assert.equal(await evaluate('document.querySelector("#wbGroups strong").textContent'), '결제 작업');

  // 3. An unnamed group goes away when its split is back to one panel.
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(third))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([third]))}`, 'third panel alone');
  assert.equal(await drag(first, pane(third), .85, .5), true);
  await waitFor(`document.querySelectorAll('#wbGroups .wb-group-row').length === 2 && Boolean(document.querySelector('#wbGroups input[data-group-name]'))`, 'second group with its name open');
  assert.equal((await rows())[1].name, numbered(2), 'groups are numbered');
  await typeName(numbered(2), 'Escape');
  await waitFor(`!document.querySelector('#wbGroups input[data-group-name]')`, 'Escape keeps the numbered name');
  await evaluate(`document.querySelector(${lit(`${pane(first)} [data-hide-terminal]`)}).click()`);
  await waitFor(`document.querySelectorAll('#wbGroups .wb-group-row').length === 1`, 'the unnamed group disappears with its mixed split');

  // 4. Ungrouping keeps every terminal and panel.
  await evaluate('document.querySelector("#wbGroups [data-group-menu]").click()');
  await evaluate('document.querySelector("#wbGroups [data-group-dissolve]").click()');
  await waitFor(`document.querySelector('#wbGroups').hidden`, 'ungroup removes the named group');
  assert.deepEqual(identities().filter(item => item.id !== third), before, 'groups never start, stop or replace a terminal');
  assert.equal(await evaluate('WhiteboxWorkspace.getState().spaces[0].tabs.length'), 3, 'every panel remains');
  assert.deepEqual(new Set(await visible()).size >= 1, true);
  // 5. A split made inside one panel ("+ 터미널", a new terminal beside one)
  //    makes no group: it stays that panel's own screen, comes back with its
  //    project, and survives a reload. An old saved state without groups does
  //    not turn it into one either.
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(first))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([first]))}`, 'a sidebar terminal opens alone');
  await evaluate('WhiteboxWorkspace.createTerminal("row")');
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2 && !WhiteboxWorkspace.getState().busy`, 'a new terminal beside it');
  const added = await activeId();
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal((await rows()).length, 0, 'a split inside one panel makes no group');
  assert.equal(await evaluate('document.querySelector("#wbGroups").hidden'), true, 'no group section for a split inside one panel');
  await evaluate(`document.querySelector('[data-add-panel-terminal]') && document.querySelector('#wbSpaces [data-space]').click()`);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(new Set(await visible()), new Set([first, added]), 'pressing the project keeps the panel\'s own split');
  assert.equal((await rows()).length, 0, 'pressing the project makes no group of it');
  await evaluate('new Promise(resolve => setTimeout(resolve, 150))'); // let the app's own save land before the fixture rewrites it
  await evaluate(`(() => { const state = JSON.parse(localStorage.getItem('whitebox:workspace:v2')); delete state.groups; localStorage.setItem('whitebox:workspace:v2', JSON.stringify(state)); })()`);
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace) && document.querySelectorAll("#wbCanvas .wb-pane").length === 2', 'the panel split after reload', 15000);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal((await rows()).length, 0, 'a split saved inside one panel is not turned into a group on load');
  console.log('PASS groups: a split inside one panel makes no group and stays the panel screen');

  // 6. The person makes it a group: the terminal dropped on "새 그룹", then the
  //    other one dropped on that group.
  assert.equal(await drag(first, '#wbGroups .wb-group-new', .5, .5), true, 'the "새 그룹" row takes the drop');
  await waitFor(`Boolean(document.querySelector('#wbGroups input[data-group-name]'))`, 'the hand-made group opens its name');
  // A press on ⋯ while the name is typed opens the menu and keeps that name:
  // the list used to be written again under the press, so its click never came.
  win.webContents.debugger.attach('1.3');
  try {
    const more = await at('#wbGroups [data-group-menu]');
    await evaluate(`document.querySelector('#wbGroups input[data-group-name]').value = ${lit(numbered(9))}`);
    for (const type of ['mousePressed', 'mouseReleased']) await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...more, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  } finally { win.webContents.debugger.detach(); }
  await waitFor(`Boolean(document.querySelector('#wbGroups .wb-group-menu')) && !document.querySelector('#wbGroups input[data-group-name]')`, 'a press on ⋯ while naming opens the menu');
  assert.equal((await rows())[0].name, numbered(9), 'the typed name is kept');
  await evaluate('document.querySelector("#wbGroups [data-group-rename]").click()');
  await waitFor(`Boolean(document.querySelector('#wbGroups input[data-group-name]'))`, 'rename opens the name again');
  await typeName(numbered(1), 'Enter');
  await waitFor(`!document.querySelector('#wbGroups input[data-group-name]')`, 'the name goes back');
  assert.equal(await drag(added, '#wbGroups .wb-group-row', .5, .5), true);
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2 && document.querySelector('#wbGroups .wb-group-row')?.classList.contains('active')`, 'the second terminal joins the group');
  assert.deepEqual(new Set(await visible()), new Set([first, added]));
  assert.equal((await rows()).length, 1, 'one group made by hand');
  // 7. Dragging a whole panel onto a group adds its terminals beside the
  //    group's selected terminal, like "+ 터미널" adds to a panel.
  const thirdPanel = await evaluate(`WhiteboxWorkspace.getState().spaces[0].tabs.find(panel => JSON.stringify(panel.layout).includes(${lit(third)})).id`);
  const panelCountBefore = await evaluate('WhiteboxWorkspace.getState().spaces[0].tabs.length');
  const groupBefore = await evaluate('WhiteboxWorkspace.getState().spaces[0].viewLayout');
  const selectedBefore = await activeId();
  const centre = selector => evaluate(`(() => { const r = document.querySelector(${lit(selector)}).getBoundingClientRect(); return { x: r.left + 6, y: r.top + 4 }; })()`);
  // The panel's name line is its drag handle.
  await still();
  const from = await evaluate(`(() => { const r = document.querySelector('[data-drag-panel=' + ${lit(JSON.stringify(thirdPanel))} + '] .wb-panel-name').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const to = await evaluate(`(() => { const r = document.querySelector('#wbGroups [data-group-row]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  win.webContents.debugger.attach('1.3');
  try {
    const mouse = params => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', params);
    await mouse({ type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
    for (let step = 1; step <= 8; step++) await mouse({ type: 'mouseMoved', x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8, button: 'left', buttons: 1 });
    assert.equal(await evaluate(`document.querySelector('#wbGroups [data-group-row]').dataset.dropDirection`), 'group', 'the group shows it takes the drop');
    await mouse({ type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1 });
  } finally { win.webContents.debugger.detach(); }
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 3`, 'the dropped panel joins the group');
  assert.deepEqual(new Set(await visible()), new Set([first, added, third]));
  assert.deepEqual((await rows()).map(row => row.active), [true], 'still one group, now holding the panel');
  assert.equal(await evaluate('WhiteboxWorkspace.getState().spaces[0].tabs.length'), panelCountBefore, 'the panel itself stays');
  // Same placement as a new terminal: split beside the selected terminal, then the usual grid.
  const layoutModule = require('../../renderer/terminal-workspace-layout');
  assert.deepEqual(await evaluate('WhiteboxWorkspace.getState().spaces[0].viewLayout'), layoutModule.split(groupBefore, selectedBefore, third, 'row'), 'placed like a terminal added to a panel');
  console.log('PASS groups: dragging a panel onto a group adds it beside the selected terminal');

  // 8. A terminal added to a group's terminal joins that group, not a new one:
  //    from its panel's "+ 터미널" after opening the terminal alone (the "+"
  //    shows on the selected panel), and by splitting the focused terminal.
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(third))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([third]))}`, 'the group terminal opens alone');
  await evaluate(`document.querySelector('[data-add-panel-terminal=' + ${lit(JSON.stringify(thirdPanel))} + ']').click()`);
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 4 && !WhiteboxWorkspace.getState().busy`, 'the new terminal shows inside the group');
  const joined = (await visible()).find(id => ![first, added, third].includes(id));
  assert(joined, 'a fourth terminal is on screen');
  assert.deepEqual((await rows()).map(row => row.active), [true], '"+ 터미널" of a member panel changes the group, it does not make a new one');
  assert.equal(await evaluate(`JSON.stringify(WhiteboxWorkspace.getState().spaces[0].tabs.find(panel => panel.id === ${lit(thirdPanel)}).layout).includes(${lit(joined)})`), true, 'the new terminal belongs to the panel whose "+ 터미널" made it');
  await evaluate('WhiteboxWorkspace.createTerminal("column")');
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 5 && !WhiteboxWorkspace.getState().busy`, 'a split of the focused terminal stays in the group');
  assert.deepEqual((await rows()).map(row => row.active), [true], 'splitting inside the group keeps one group');
  assert.equal(await evaluate('document.querySelector("#wbGroups .wb-group-copy small").textContent').then(text => /5/u.test(text)), true, 'the group counts its five terminals');
  console.log('PASS groups: a terminal added while a group is on screen joins that group');

  // 8b. Pressing a project never makes a group: ungrouped while another place
  //     (an independent panel) was shown, the project shows one terminal, not
  //     its old split as a new "그룹 N".
  const project = await evaluate('WhiteboxWorkspace.getState().spaces[0].id');
  await evaluate('WhiteboxWorkspace.createTerminal("", WhiteboxWorkspace.getState().standalone)');
  await waitFor(`WhiteboxWorkspace.getState().selectedSpace === 'standalone' && !WhiteboxWorkspace.getState().busy`, 'an independent panel on screen');
  // Let its terminal finish loading on screen: parked while loading it would
  // still count as starting in the 3-day cleanup check below.
  await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 1 && !document.querySelector('#wbCanvas .wb-pane-loading')`, 'the independent terminal loaded');
  assert.deepEqual((await rows()).map(row => row.active), [false], 'the group is kept while another place shows');
  await evaluate('document.querySelector("#wbGroups [data-group-menu]").click()');
  await evaluate('document.querySelector("#wbGroups [data-group-dissolve]").click()');
  await waitFor('document.querySelectorAll("#wbGroups .wb-group-row").length === 0', 'ungrouped from another place');
  await evaluate(`document.querySelector('#wbSpaces [data-space=' + ${lit(JSON.stringify(project))} + ']').click()`);
  await waitFor(`WhiteboxWorkspace.getState().selectedSpace === ${lit(project)}`, 'the project is pressed');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((await rows()).length, 0, 'pressing the project makes no group');
  assert.equal((await visible()).length, 1, 'the project shows one terminal, not the old split');
  console.log('PASS groups: pressing a project after ungrouping elsewhere shows one terminal and makes no group');

  // 8b. A terminal pulled out of a group into its own window stays that group's;
  //     closing the window puts it back into that same group, also from another
  //     screen, and makes no new group. Two terminals: the group has one left on screen.
  const savedGroups = () => evaluate(`(() => { const ids = t => t ? (t.id ? [t.id] : [...ids(t.first), ...ids(t.second)]) : []; const saved = JSON.parse(localStorage.getItem('whitebox:workspace:v2') || '{}'); return (saved.groups?.groups || []).map(g => ({ id: g.id, ids: ids(g.layout).sort() })); })()`);
  const home = await activeId();
  await evaluate('document.querySelector("[data-new-panel]").click()');
  await waitFor(`WhiteboxWorkspace.getState().activeId !== ${lit(home)} && !WhiteboxWorkspace.getState().busy`, 'a panel to group with');
  const mate = await activeId();
  await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(home))} + ']').click()`);
  await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([home]))}`, 'home alone');
  for (const elsewhere of [false, true]) {
    assert.equal(await drag(mate, pane(home), .85, .5), true);
    await waitFor(`document.querySelectorAll('#wbCanvas .wb-pane').length === 2 && document.querySelectorAll('#wbGroups .wb-group-row').length === 1`, 'a group of two');
    await evaluate(`(() => { const input = document.querySelector('#wbGroups input[data-group-name]'); if (input) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); })()`);
    const made = await savedGroups();
    assert.equal(made.length, 1);
    assert.equal(await evaluate(`WhiteboxWorkspace.popOut(${lit(mate)})`), true, 'the terminal goes out into its own window');
    await waitFor(`WhiteboxWorkspace.getState().outside.includes(${lit(mate)}) && document.querySelectorAll('#wbCanvas .wb-pane').length === 1`, 'out of the screen');
    const away = await savedGroups();
    assert.deepEqual(away.map(group => group.id), [made[0].id], 'the group stays while its terminal is out');
    if (elsewhere) {
      await evaluate('document.querySelector("[data-new-panel]").click()');
      await waitFor(`![${lit(home)}, ${lit(mate)}].includes(WhiteboxWorkspace.getState().activeId) && !WhiteboxWorkspace.getState().busy`, 'another screen while it is out');
    }
    win.webContents.send('terminal-window:changed', { id: mate, open: false });
    await waitFor(`!WhiteboxWorkspace.getState().outside.length && document.querySelectorAll('#wbCanvas .wb-pane').length === 2`, 'back on the group\'s screen');
    const back = await savedGroups();
    assert.deepEqual(back, [{ id: made[0].id, ids: [home, mate].sort() }], `back in the same group, no new one${elsewhere ? ' (from another screen)' : ''}`);
    assert.deepEqual((await visible()).sort(), [home, mate].sort());
    await evaluate('document.querySelector("#wbGroups [data-group-menu]").click()');
    await evaluate('document.querySelector("#wbGroups [data-group-dissolve]").click()');
    await waitFor('document.querySelectorAll("#wbGroups .wb-group-row").length === 0', 'ungrouped for the next round');
    await evaluate(`document.querySelector('[data-instance=' + ${lit(JSON.stringify(home))} + ']').click()`);
    await waitFor(`JSON.stringify([...document.querySelectorAll('#wbCanvas .wb-pane')].map(node => node.dataset.terminalId)) === ${lit(JSON.stringify([home]))}`, 'home alone again');
  }
  console.log('PASS groups: a terminal pulled out of a group and put back is in the same group again, also from another screen');

  // 9. "3일간 안 쓴 세션 정리" (above the trash) moves terminals unused for 3 days to the trash, after asking.
  const total = await evaluate(`WhiteboxWorkspace.getState().spaces.concat(WhiteboxWorkspace.getState().standalone).flatMap(owner => owner.tabs).flatMap(panel => JSON.stringify(panel.layout).match(/"id":"[^"]+"/gu) || []).length`);
  const keep = await activeId();
  // A shell that is still starting counts as working, and a working terminal is
  // in use "now": seen after the clock below has moved, that is days ahead, and
  // it would never count as unused. So first all of them stay quiet for longer
  // than the time between two looks at them (2.5 s).
  const deadline = Date.now() + 60000;
  for (let quietSince = 0; !quietSince || Date.now() - quietSince < 3000;) {
    const working = await evaluate(`[...document.querySelectorAll('.wb-instance-row .wb-terminal-state')].filter(node => ['working', 'waiting', 'starting', 'stopping'].includes(node.dataset.state)).length`);
    quietSince = working ? 0 : quietSince || Date.now();
    assert(Date.now() < deadline, `${working} terminals are still working`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await evaluate('window.realNow = Date.now; Date.now = () => realNow() + 2 * 24 * 60 * 60 * 1000; true');
    assert.equal(await evaluate(`document.querySelector('#wbStaleCount').textContent`), '0', 'two days unused is not stale yet');
    await evaluate('Date.now = () => realNow() + 4 * 24 * 60 * 60 * 1000; true');
    assert.equal(await evaluate(`document.querySelector('.wb-sidebar-bottom #wbStaleCleanup')?.nextElementSibling?.dataset.action`), 'trash', 'the cleanup row sits right above the trash');
  try {
    await waitFor(`document.querySelector('#wbStaleCount').textContent === ${lit(String(total - 1))} && !document.querySelector('#wbStaleCleanup').disabled`, 'every terminal but the one in use counts as unused for 3 days', 10000);
    await evaluate('document.querySelector("#wbStaleCleanup").click()');
    await waitFor(`document.querySelector('#wbStaleSessions').open && document.querySelectorAll('#wbStaleList li').length === ${total - 1}`, 'the cleanup asks first and lists the terminals');
    await evaluate(`(() => { const dialog = document.querySelector('#wbStaleSessions'); dialog.querySelector('button[value=clean]').click(); })()`);
    await waitFor(`WhiteboxWorkspace.getState().trash.length === ${total - 1} && !WhiteboxWorkspace.getState().busy`, 'unused terminals move to the trash', 20000);
    assert.equal(await activeId(), keep, 'the terminal in use stays');
    await waitFor(`document.querySelector('#wbStaleCount').textContent === '0' && document.querySelector('#wbStaleCleanup').disabled`, 'nothing left to clean');
  } finally { await evaluate('Date.now = realNow; true'); }
  console.log('PASS groups: cleaning sessions unused for 3 days asks, then moves them to the trash and keeps the one in use');
  console.log('PASS groups: a mixed split by drag becomes "그룹 N" with its name open, rename, same group on re-split, reopen and reload, unnamed group dropped when unmixed, ungroup keeps PTYs and panels, a split inside one panel makes no group (also on load), a group made by hand from it');
  await new Promise(resolve => process.stdout.write('', resolve));
};
