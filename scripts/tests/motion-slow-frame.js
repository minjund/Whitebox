'use strict';
// MOTION_SLOW_FRAME=<ms> makes every frame of the tested page take at least that
// long, like a busy CI computer. Off by default. The motion checks must pass at
// any value (try 100, 250 and 450): they may not guess how long a frame takes.
// Put this text in front of a script that runs in the page; it starts only once
// per page and stays on for all that follows in it.
const raw = process.env.MOTION_SLOW_FRAME || '0', ms = Number(raw);
if (!(ms >= 0 && ms <= 2000)) throw new Error(`MOTION_SLOW_FRAME must be 0 to 2000 (ms): ${raw}`);
module.exports = ms ? `
  if (!window.motionSlowFrame) {
    window.motionSlowFrame = ${ms};
    const slow = () => { const end = performance.now() + ${ms}; while (performance.now() < end); requestAnimationFrame(slow); };
    requestAnimationFrame(slow);
  }
` : '';
