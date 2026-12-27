'use strict';
// Where the main window is dragged instead of clicked, for the checks of what lies near its top edge.
module.exports = `(() => {
  // Chromium adds the drag and no-drag boxes up in tree order, open dialogs with what is in them
  // last, whatever is drawn on top: the last box over a point decides. The value is inherited, by a
  // dialog's backdrop too, which is as large as the window. Checked against native clicks on macOS.
  window.__dragAt = (x, y) => {
    let region = 'none';
    const add = (style, box) => {
      const value = style.webkitAppRegion || style.getPropertyValue('app-region');
      if (['drag', 'no-drag'].includes(value) && box.width && box.height && x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height) region = value;
    };
    const walk = node => {
      const style = getComputedStyle(node), strip = getComputedStyle(node, '::before');
      add(style, node.getBoundingClientRect());
      if (strip.content !== 'none' && strip.position === 'fixed' && node.getClientRects().length) add(strip, { left: parseFloat(strip.left), top: parseFloat(strip.top), width: parseFloat(strip.width), height: parseFloat(strip.height) });
      for (const child of node.children) if (!child.matches('dialog:modal')) walk(child);
    };
    walk(document.documentElement);
    for (const dialog of document.querySelectorAll('dialog:modal')) { add(getComputedStyle(dialog, '::backdrop'), { left: 0, top: 0, width: innerWidth, height: innerHeight }); walk(dialog); }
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
