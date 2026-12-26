'use strict';
// While the sidebar slides, it is drawn whole up to its own edge (docs/MOTION.md, SIDE-21).
// It takes no clicks when it leaves, so elementFromPoint cannot tell what covers it: the
// pixels in a column just inside its edge are compared with the same column at rest.
const assert = require('node:assert/strict');
const page = require('./motion-page');
const INSIDE = 8; // px from the edge

// Begins and ends with the sidebar shown and motion allowed.
module.exports = async function sidebarStaysWhole({ evaluate, win, name }) {
  const run = body => evaluate(`(async () => { ${page}
    const root = document.querySelector('#terminalWorkspace'), side = root.querySelector('.wb-sidebar'), right = () => side.getBoundingClientRect().right;
    const press = () => root.querySelector(root.classList.contains('sidebar-hidden') ? '.wb-sidebar-show' : '.wb-sidebar-hide').click();
    // Pressed, and held at a moment of the slide.
    const hold = ms => { press(); for (const item of moving(root)) { item.pause(); item.currentTime = ms; } return right(); };
    const end = async () => { for (const item of root.getAnimations({ subtree: true })) if (item.effect.getTiming().iterations !== Infinity) item.finish(); await rest(root); await frame(); return right(); };
    { ${body} } })()`);
  const height = win.getContentSize()[1];
  const column = async edge => { const image = await win.webContents.capturePage({ x: Math.round(edge) - INSIDE, y: 0, width: 1, height }); return { bits: image.toBitmap(), row: image.toBitmap().length / image.getSize().height }; };
  // The part of the rows that differ.
  const differs = (one, other) => {
    assert.equal(one.bits.length, other.bits.length); let rows = 0, count = 0;
    for (let at = 0; at < one.bits.length; at += one.row, count++) if ([0, 1, 2].some(part => Math.abs(one.bits[at + part] - other.bits[at + part]) > 3)) rows++;
    return rows / count;
  };
  const theme = await evaluate('document.documentElement.dataset.theme || ""');
  try {
    for (const look of ['light', 'dark']) {
      await run(`document.documentElement.dataset.theme = '${look}'; await wait(400);`);
      const whole = await run('return end();'), rest = await column(whole);
      const steps = [['hiding', 'return hold(105);'], ['turned to showing', 'return hold(90);'], ['turned to hiding', 'return hold(90);'], ['hiding, later', 'for (const item of root.getAnimations({ subtree: true })) if (item.playState === "paused") item.currentTime = 195; return right();'], ['showing', 'await end(); return hold(165);']];
      for (const [step, body] of steps) {
        const edge = await run(body);
        assert(edge > INSIDE * 2 && edge < whole - 2, `${name}, ${look}, ${step}: held on its way: ${edge} of ${whole}`);
        // It stands still, but its picture can come some frames later.
        let part = 1;
        for (const last = Date.now() + 3000; part > .05 && Date.now() < last;) { part = differs(rest, await column(edge)); if (part > .05) await new Promise(resolve => setTimeout(resolve, 60)); }
        assert(part <= .05, `${name}, ${look}, ${step}: something covers the sidebar inside its edge: ${Math.round(part * 100)}% of the column`);
      }
      await run('await end();');
    }
  } finally { await evaluate(`{ const theme = ${JSON.stringify(theme)}; if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme; }`); }
};
