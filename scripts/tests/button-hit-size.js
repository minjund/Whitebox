'use strict';
const assert = require('node:assert/strict');

// Icon buttons have two sizes (styles-workspace-base.css): S inside a row, a heading or a header bar,
// M on their own. Their hover fill is that square, with the picture in the middle.
const SIZES = {
  22: ['.wb-side-heading>button', '.wb-space-row>.wb-remove-project', '.wb-panel-head>.wb-panel-color-button', '.wb-instance-row>.wb-trash-instance', '.wb-group-row>.wb-group-more', '.wb-error>button', '.wb-pane>header>button'],
  28: ['.wb-brand>button', '.wb-settings-row>.wb-theme-button', '.wb-top-gap>.wb-sidebar-show', 'dialog header>button', '#wbFontDecrease>button', '#wbFontIncrease>button'],
};

// Measures every such button that is laid out now; `required` names the ones that must be there.
module.exports = async (evaluate, required, label) => {
  const found = await evaluate(`Object.entries(${JSON.stringify(SIZES)}).flatMap(([size, selectors]) => selectors.flatMap(selector =>
    [...document.querySelectorAll('#terminalWorkspace ' + selector)].filter(button => button.getBoundingClientRect().width).map(button => {
      const box = button.getBoundingClientRect(), picture = [...button.querySelectorAll('svg, i')].find(node => node.getBoundingClientRect().width), glyph = picture?.getBoundingClientRect();
      return { selector, size: Number(size), width: box.width, height: box.height, radius: getComputedStyle(button).borderTopLeftRadius,
        across: glyph ? Math.abs((glyph.left - box.left) - (box.right - glyph.right)) : 0, down: glyph ? Math.abs((glyph.top - box.top) - (box.bottom - glyph.bottom)) : 0 };
    })))`);
  for (const selector of required) assert.ok(found.some(item => item.selector === selector), `${label}: ${selector} is on screen`);
  const off = found.filter(item => Math.abs(item.width - item.size) > 0.5 || Math.abs(item.height - item.size) > 0.5 || item.radius !== '6px' || item.across > 1 || item.down > 1);
  assert.deepEqual(off, [], `${label}: icon buttons keep their square and a centred picture`);
};
