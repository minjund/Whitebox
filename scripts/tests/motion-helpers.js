'use strict';
// The shared helpers of renderer/motion.js for what leaves, travels, arrives in
// turn, counts and unfolds. `run` puts an empty `box` (300 px wide, at the top
// left of the page) in front of each script; see workspace-motion.js.
module.exports = async function helperChecks({ run, media, assert }) {
  const helpers = body => run(`
    const layers = () => [...document.body.children].filter(item => item.shadowRoot && item.inert), first = item => item.effect.getKeyframes()[0];
    const at = (animation, ms) => { animation.pause(); animation.currentTime = ms; };
    ${body}`);

  // Leaving: the node is gone at once, and its picture can be seen but not found, pressed or counted.
  const left = await helpers(`const seen = []; await until(() => !layers().length, 'no picture left');
    box.innerHTML = '<div data-scroll style="height:60px;overflow:auto"><p data-k="a" id="one" class="mine" style="margin:0;height:50px;color:rgb(1, 2, 3)">text <input value="x"></p><p data-k="b" style="margin:0;height:50px">b</p></div>';
    const area = box.firstChild, row = area.firstChild; row.querySelector('input').value = 'typed'; area.scrollTop = 20;
    const animation = M.leave(row); seen.push(area.scrollHeight, area.scrollTop); row.remove(); at(animation, 40);
    const layer = layers()[0], copy = layer.shadowRoot.firstElementChild, look = getComputedStyle(copy), rect = copy.getBoundingClientRect();
    seen.push(layers().length, document.querySelectorAll('.mine, #one, [data-k=a]').length, document.body.textContent.includes('typed'), layer.contains(document.elementFromPoint(10, 10)), layer.getAttribute('aria-hidden'));
    seen.push([rect.top, rect.height, look.color, copy.querySelector('input').value], getComputedStyle(layer).clipPath.startsWith('inset(0px '), Number(getComputedStyle(layer).opacity) < 1);
    animation.play(); await until(() => !layers().length, 'the picture goes'); seen.push(M.leave(row), M.leave([])); return seen;`);
  assert.deepEqual(left, [100, 20, 1, 0, false, false, 'true', [-20, 50, 'rgb(1, 2, 3)', 'typed'], true, true, null, null], JSON.stringify(left));
  // Several at once are one picture; what lies under an open dialog leaves none, what is in it does.
  assert.deepEqual(await helpers(`const seen = []; box.innerHTML = '<i>1</i><i>2</i><dialog><b>in it</b></dialog>'; const dialog = box.lastChild;
    const both = M.leave(box.querySelectorAll('i')); seen.push(layers()[0].shadowRoot.children.length); both.cancel(); await until(() => !layers().length, 'cancelled');
    dialog.style.cssText = 'inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0'; dialog.showModal(); seen.push(M.leave(box.querySelector('i')));
    const inside = M.leave(dialog.firstChild); at(inside, 10); seen.push(layers().length, layers()[0].matches(':popover-open')); inside.cancel(); await until(() => !layers().length, 'gone'); dialog.close(); return seen;`), [2, null, 1, true]);
  // Leaving again from the same place shows the newest picture only; one from another place stays.
  assert.deepEqual(await helpers(`const seen = []; box.innerHTML = '<p>1</p><p>2</p>'; const [one, two] = box.children;
    M.leave(one); M.leave(two); seen.push(layers().length); box.firstChild.textContent = 'new'; M.leave(one); seen.push(layers().length, layers().map(item => item.shadowRoot.textContent));
    await until(() => !layers().length, 'all gone'); M.leave(one); seen.push(layers().length); await until(() => !layers().length, 'gone again'); return seen;`), [2, 2, ['2', 'new'], 1]);
  // In a list that is written again: only what is gone, with the look it had in its place, and the list itself stays as written.
  const list = await helpers(`const html = keys => keys.map(key => '<section data-k="' + key + '" style="height:20px"><em class="deep">' + key + '</em></section>').join(''), sheet = document.createElement('style'); sheet.textContent = '.lot section em.deep{color:rgb(9, 8, 7)}'; box.className = 'lot'; box.append(sheet);
    const area = document.createElement('div'); box.append(area); const draw = (keys, scope = '') => M.update(area, { items: '[data-k]', key: item => item.dataset.k, leave: true, scope }, () => { area.innerHTML = html(keys); });
    const seen = []; draw(['a', 'b', 'c']); draw(['a', 'b', 'c']); seen.push(layers().length); draw(['a', 'c']);
    const copy = layers()[0].shadowRoot.children; seen.push(copy.length, copy[0].textContent, copy[0].getBoundingClientRect().top, getComputedStyle(copy[0].firstChild).color, area.innerHTML === html(['a', 'c']), area.lastChild.getAnimations().map(first).map(item => item.translate).join());
    await until(() => !layers().length, 'gone'); draw(['z'], 'another'); seen.push(layers().length); return seen;`);
  assert.deepEqual(list, [0, 1, 'b', 20, 'rgb(9, 8, 7)', true, '0px 20px', 0], JSON.stringify(list));

  // The highlight comes from the old row, goes on from where it is when the next key comes, and stays when the list is another one.
  const travel = await helpers(`const seen = [], sheet = '<style>.t{position:relative;height:20px}.t.on::before{content:"";position:absolute;inset:0;z-index:-1}</style>';
    const draw = (on, scope = '', quiet = false) => M.travel(box, { selected: '.on', scope, quiet }, () => { box.innerHTML = sheet + [0, 1, 2, 3].map(index => '<div class="t' + (index === on ? ' on' : '') + '">' + index + '</div>').join(''); });
    const place = () => { const style = getComputedStyle(box.querySelector('.on'), '::before'); return box.querySelector('.on').offsetTop + parseFloat(style.top); };
    seen.push(draw(0)); const one = draw(1); at(one, 0); seen.push(first(one).inset, place(), box.scrollHeight); at(one, 90); const seenAt = place(); const two = draw(2); at(two, 0); seen.push(Math.abs(place() - seenAt) < 1, seenAt > 0 && seenAt < 20);
    two.finish(); seen.push(place(), draw(2), draw(3, 'typed'), draw(0, 'typed', true)); return seen;`);
  assert.deepEqual(travel, [null, '-20px 0px 20px', 0, 80, true, true, 40, null, null, null], JSON.stringify(travel));

  // One after the other, 30 ms apart, and a long list not longer than 120 ms.
  assert.deepEqual(await helpers(`const lay = count => { box.innerHTML = '<p>x</p>'.repeat(count) + '<p hidden>y</p>'; return M.stagger(box.children, { from: 'below' }).map(item => item.effect.getTiming().delay); };
    const few = lay(3); return [few, lay(25).length, Math.max(...lay(25)), getComputedStyle(box.children[24]).opacity, lay(0)];`), [[0, 30, 60], 25, 120, '0', []]);
  // Counts: only a real change, up from below and down from above, also through a rebuilt list.
  const counts = await helpers(`box.innerHTML = '<b>5</b>'; const count = box.firstChild, from = item => item && first(item).translate; const seen = [from(M.value(count, '4')), from(M.value(count, 9)), M.value(count, '5'), M.value(count), from(M.value(count, 'done'))];
    const draw = pairs => { M.update(box, { items: '[data-k]', key: item => item.dataset.k, values: 'b' }, () => { box.innerHTML = pairs.map(([key, text]) => '<div data-k="' + key + '"><b>' + text + '</b></div>').join(''); }); return [...box.querySelectorAll('b')].map(item => item.getAnimations().length).join(''); };
    return [...seen, draw([['a', 1], ['b', 1]]), draw([['a', 1], ['b', 2]]), draw([['a', 1], ['b', 2]]), draw([['n', 1], ['a', 1], ['b', 2]])];`);
  assert.deepEqual(counts, ['0px 6px', '0px -6px', null, null, '0px 6px', '00', '01', '00', '000'], JSON.stringify(counts));
  // A section opens to its own height and ends without anything written on it.
  const height = await helpers(`box.innerHTML = '<section style="padding:10px;border:1px solid"><p style="margin:0;height:78px"></p></section><i>next</i>'; const part = box.firstChild, open = M.height(part, 0); at(open, 0);
    const seen = [part.offsetHeight]; at(open, 90); seen.push(part.offsetHeight > 10 && part.offsetHeight < 90); open.finish(); seen.push(part.offsetHeight, part.getAttribute('style'), M.height(part, 100));
    const more = M.height(part, 60); at(more, 0); seen.push(part.offsetHeight); more.cancel(); return seen;`);
  assert.deepEqual(height, [2, true, 100, 'padding:10px;border:1px solid', null, 60], JSON.stringify(height));
  // A pressed item that sinks around its middle has not moved.
  assert.deepEqual(await run(`draw(['a', 'b']); node('b').style.scale = '.9'; draw(['a', 'b', 'c']); return moves();`), { c: 'enter' });

  await media('reduce');
  assert.deepEqual(await helpers(`box.innerHTML = '<p class="on">1</p>'; const part = box.firstChild; M.travel(box, { selected: '.on' }, () => {}); let ran = 0;
    const seen = [M.leave(part), M.stagger([part]), M.value(part, '0'), M.height(part, 0), M.travel(box, { selected: '.on' }, () => { ran++; }), M.spread(() => { ran++; }), ran, layers().length, getComputedStyle(document.documentElement).getPropertyValue('--motion-press').trim()]; return seen;`),
  [null, [], null, null, null, null, 2, 0, '1']);
  await media('no-preference');
};
