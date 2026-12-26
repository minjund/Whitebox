'use strict';
// Where the main window is dragged instead of clicked, for the checks of what lies near its top edge.
module.exports = `(() => {
  // Chromium adds the drag and no-drag boxes up in tree order, open dialogs
  // last, whatever is drawn on top: the last box over a point decides.
  window.__dragAt = (x, y) => {
    const all = [...document.querySelectorAll('*')], top = all.filter(node => node.matches('dialog:modal'));
    let region = 'none';
    for (const node of [...all.filter(node => !top.includes(node)), ...top]) {
      const value = getComputedStyle(node).webkitAppRegion || getComputedStyle(node).getPropertyValue('app-region');
      if (!['drag', 'no-drag'].includes(value)) continue;
      const box = node.getBoundingClientRect();
      if (box.width && box.height && x >= box.left && x < box.right && y >= box.top && y < box.bottom) region = value;
    }
    return region === 'drag';
  };
  // Every control inside a screen, scrolled to: how many there are, and those that would not get a click.
  window.__reach = root => {
    const controls = [...document.querySelector(root).querySelectorAll('button, input, textarea, [data-chat-row]')].filter(node => node.getClientRects().length);
    const missed = controls.filter(node => {
      node.scrollIntoView({ block: 'nearest' });
      const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
      return __dragAt(x, y) || !hit || !(node.contains(hit) || hit.contains(node) && hit.tagName === 'LABEL');
    });
    return { count: controls.length, missed: missed.map(node => node.outerHTML.slice(0, 120)) };
  };
  return true;
})()`;
