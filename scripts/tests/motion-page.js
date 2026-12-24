'use strict';
// Helpers put in front of a script that runs in the page, shared by the workspace-motion checks.
//
// On a busy computer a motion that has been made can still wait for its first
// frame after several animation frames, and ends that much later. So no check
// may guess the time: what began is read in the same step as the action, `seek`
// puts it at a moment, `rest` waits until it has really ended by itself, and
// `until` answers in the step that changed the page, before the next frame.
// MOTION_SLOW_FRAME slows the page's frames down (motion-slow-frame.js).
module.exports = `${require('./motion-slow-frame')}
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const until = (test, label) => new Promise((resolve, reject) => {
    const end = performance.now() + 10000, stop = () => { observer.disconnect(); clearInterval(timer); };
    const check = () => {
      try {
        const value = test();
        if (value) { stop(); resolve(value); } else if (performance.now() > end) { stop(); reject(new Error('Never happened: ' + label)); }
      } catch (error) { stop(); reject(error); }
    };
    const observer = new MutationObserver(check), timer = setInterval(check, 40);
    observer.observe(document.querySelector('#terminalWorkspace'), { subtree: true, childList: true, attributes: true, characterData: true });
    check();
  });
  // What plays in \`node\` (spinners left out): it has been made, also when its first frame is still to come.
  const moving = node => node.getAnimations({ subtree: true }).filter(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity);
  const seek = (node, ms) => { const list = moving(node); for (const item of list) item.currentTime = ms; return list.length; };
  const rest = async node => { for (const end = performance.now() + 5000; performance.now() < end;) { if (!moving(node).length) return; await wait(16); } throw new Error('Never came to rest: ' + (node.id || node.className)); };
  const look = node => { const style = getComputedStyle(node); return style.display === 'none' ? 'gone' : Number(style.opacity) === 1 ? 'full' : 'part'; };
  // What the helpers of motion.js begin on nodes of \`selector\` while \`action\` runs. For "nothing
  // plays": looking afterwards would miss a motion that a slow computer has already finished.
  const began = async (selector, action) => {
    const own = Element.prototype.animate, nodes = [];
    Element.prototype.animate = function(...args) { nodes.push(this); return own.apply(this, args); };
    try { await action(); } finally { Element.prototype.animate = own; }
    return nodes.filter(node => node.matches(selector)).length;
  };
  // Halfway through what has just begun (60 ms is within the shortest motion); without a motion this is the final picture.
  const halfway = node => { seek(node, 60); return look(node); };
`;
