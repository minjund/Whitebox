'use strict';
// What the main workspace shows moving (renderer/workspace-motion.js) and what
// it must not disturb. Real page, real terminals.
const assert = require('node:assert/strict');

module.exports = async function workspaceMotionChecks({ evaluate, waitFor, win, manager }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  // Everything runs inside the page: a round trip per step would outlast the motion.
  const run = body => evaluate(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const $ = selector => document.querySelector('#terminalWorkspace ' + selector), all = selector => [...document.querySelectorAll('#terminalWorkspace ' + selector)];
    const state = () => WhiteboxWorkspace.getState();
    const until = async (test, label) => { for (let left = 150; left; left--) { const value = test(); if (value) return value; await wait(40); } throw new Error('Never happened: ' + label); };
    const kind = animation => { const first = animation.effect.getKeyframes()[0]; return animation.transitionProperty || animation.animationName || (first.opacity === '0' ? 'enter' : first.rotate ? 'turn ' + first.rotate : 'move'); };
    // selector -> what plays on it now, spinners left out
    const playing = selector => all(selector).map(node => node.getAnimations().filter(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity).map(kind).join('+'));
    const settled = async () => { await wait(330); };
    ${body}
  })()`);
  try {
    await media('no-preference');
    await waitFor('!WhiteboxWorkspace.getState().busy && WhiteboxWorkspace.getState().sessions.some(item => item.pid > 0)', 'terminal ready');
    await require('./workspace-motion-sidebar')({ run, media, assert, win, manager });
    await require('./workspace-motion-panes')({ run, media, assert, win, manager, evaluate, waitFor });
    await require('./workspace-motion-dialogs')({ run, media, assert, win });
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
};
