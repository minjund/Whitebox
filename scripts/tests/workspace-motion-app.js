'use strict';
// What the main workspace shows moving (renderer/workspace-motion.js) and what
// it must not disturb. Real page, real terminals.
const assert = require('node:assert/strict');
const page = require('./motion-page');

module.exports = async function workspaceMotionChecks({ evaluate, waitFor, win, manager, timeAgain }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  // Everything runs inside the page: a round trip per step would outlast the motion.
  const run = body => evaluate(`(async () => {
    ${page}
    const $ = selector => document.querySelector('#terminalWorkspace ' + selector), all = selector => [...document.querySelectorAll('#terminalWorkspace ' + selector)];
    const state = () => WhiteboxWorkspace.getState();
    const kind = animation => { const first = animation.effect.getKeyframes()[0]; return animation.transitionProperty || animation.animationName || (first.opacity === '0' ? 'enter' : first.rotate ? 'turn ' + first.rotate : first.clipPath ? 'grow' : 'move'); };
    // selector -> what plays on it now, spinners left out
    const playing = selector => all(selector).map(node => node.getAnimations().filter(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity).map(kind).join('+'));
    const settled = async () => { await rest(document.querySelector('#terminalWorkspace')); await until(() => ![...document.body.children].some(item => item.shadowRoot && item.inert), 'the pictures are gone'); };
    { ${body} }
  })()`);
  // Watches from before something is sent to the page; the result is read with the returned function.
  const watch = async body => { await run(`window.watched = (async () => { ${body} })(); window.watched.catch(() => {});`); return () => run('return window.watched;'); };
  try {
    await media('no-preference');
    await waitFor('!WhiteboxWorkspace.getState().busy && WhiteboxWorkspace.getState().sessions.some(item => item.pid > 0)', 'terminal ready');
    await require('./workspace-motion-sidebar')({ run, watch, media, assert, win, manager }); timeAgain();
    await require('./workspace-motion-panes')({ run, watch, media, assert, win, manager, evaluate, waitFor }); timeAgain();
    await require('./workspace-motion-dialogs')({ run, watch, media, assert, win }); timeAgain();
    await require('./workspace-motion-lists')({ run, media, assert }); timeAgain();
    await require('./workspace-motion-theme')({ run, media, assert, win, manager }); timeAgain();
    await require('./workspace-motion-slide')({ run, media, assert, win, manager, evaluate }); timeAgain();
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
};
