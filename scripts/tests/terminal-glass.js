'use strict';
// The terminal on glass (renderer/terminal-engine.js, clearBackground): its canvas is clear where a
// solid one has the background, and nothing else may differ. Every cell is drawn twice, solid and
// clear, and compared pixel by pixel with the background laid behind the clear one. The answers to a
// program that asks for the colours stay the theme's own, and a change of theme leaves nothing behind.
const assert = require('node:assert/strict');
const themes = require('../../renderer/color-themes');

module.exports = async function checkTerminalGlass(evaluate) {
  const result = await evaluate(async (dark, light) => {
    const out = {}, views = [], draw = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const make = theme => {
      const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:0;top:0;width:640px;height:300px'; document.body.append(host);
      const view = WhiteboxTerminalEngine.createView(host, { cols: 60, rows: 12, scrollback: 100, fontFamily: 'monospace', fontSize: 15, cursorBlink: false, cursorStyle: 'bar', theme });
      const said = []; view.terminal.onData(data => said.push(data)); views.push([view.terminal, host]);
      return { ...view, host, said, write: data => new Promise(resolve => view.terminal.write(data, resolve)), canvas: () => view.terminal.renderer.getCanvas() };
    };
    const pixels = (view, ground) => { const from = view.canvas(), copy = document.createElement('canvas'); copy.width = from.width; copy.height = from.height; const g = copy.getContext('2d', { willReadFrequently: true }); if (ground) { g.fillStyle = ground; g.fillRect(0, 0, copy.width, copy.height); } g.drawImage(from, 0, 0); return g.getImageData(0, 0, copy.width, copy.height).data; };
    // The terminals draw in animation frames, and a computer without a graphics card has few of them: wait
    // for frames, then until neither canvas changes any more. Whether the two are alike is not asked here.
    const frame = async () => {
      const hash = () => views.map(([terminal]) => { const from = terminal.renderer.getCanvas(); let sum = 0; for (const value of new Uint32Array(from.getContext('2d').getImageData(0, 0, from.width, from.height).data.buffer)) sum = (Math.imul(sum, 31) + value) | 0; return `${from.width}x${from.height}:${sum}`; }).join();
      const end = performance.now() + 4000; let last = '', still = 0;
      await draw(); await new Promise(resolve => setTimeout(resolve, 40));
      while (still < 2) { await draw(); const now = hash(); still = now === last ? still + 1 : 0; last = now; if (performance.now() > end) throw new Error('the terminals never stopped drawing'); }
    };
    const compare = (a, b, ground) => { const x = pixels(a, ground), y = pixels(b, ground); let most = 0, count = 0; for (let at = 0; at < x.length; at += 1) { const by = Math.abs(x[at] - y[at]); if (by) { count += 1; most = Math.max(most, by); } } return { same: x.length === y.length, most, count }; };
    const clearShare = view => { const data = pixels(view); let clear = 0; for (let at = 3; at < data.length; at += 4) if (data[at] === 0) clear += 1; return clear / (data.length / 4); };
    const text = ['plain 한글 ✓ │─┐ ░▒▓█▄▀', '\x1b[1mbold\x1b[0m \x1b[2mfaint\x1b[0m \x1b[3mitalic\x1b[0m \x1b[4munderline\x1b[0m \x1b[9mstruck\x1b[0m', '\x1b[7minverse\x1b[0m \x1b[7;31minverse red\x1b[0m \x1b[8mhidden\x1b[0m',
      Array.from({ length: 16 }, (_, n) => `\x1b[48;5;${n}m ${n} \x1b[0m`).join(''), '\x1b[38;2;255;120;0mtrue\x1b[48;2;0;60;90m colour \x1b[0m', '\x1b[44mto the edge\x1b[K\x1b[0m'].join('\r\n');
    try {
      const solid = make(dark), clear = make({ ...dark, clearBackground: true });
      for (const view of [solid, clear]) await view.write(text); await frame();
      out.cells = compare(solid, clear, dark.background); out.clear = clearShare(clear); out.solid = clearShare(solid);
      for (const view of [solid, clear]) view.terminal.select(2, 0, 90); await frame();
      out.selection = compare(solid, clear, dark.background);
      for (const view of [solid, clear]) { view.terminal.clearSelection(); await view.write('\r\n' + Array.from({ length: 30 }, (_, n) => `row ${n} \x1b[3${n % 8}mcolour\x1b[0m`).join('\r\n')); view.terminal.scrollLines(-7); } await frame(); await frame();
      out.scrolled = compare(solid, clear, dark.background);
      for (const view of [solid, clear]) { view.terminal.scrollToBottom(); view.terminal.resize(50, 10); await view.write('\x1b[2J\x1b[H' + text + '\x1b[2;1H\x1b[K\x1b[4;5H\x1b[1P'); } await frame();
      out.changed = compare(solid, clear, dark.background); // resized, a row and a cell removed: no old letters under the new
      for (const view of [solid, clear]) { view.said.length = 0; await view.write('\x1b]10;?\x07\x1b]11;?\x07\x1b]12;?\x07'); } await frame();
      out.answers = [solid.said.join(''), clear.said.join('')];
      // Another theme while it is open; the program that asked to be told is told, also when only the colours changed.
      for (const view of [solid, clear]) { await view.write('\x1b[?2031h'); view.said.length = 0; }
      solid.terminal.options.theme = { ...light, clearBackground: false }; clear.terminal.options.theme = { ...light, clearBackground: true }; await frame();
      out.light = compare(solid, clear, light.background); out.told = clear.said.join(''); clear.said.length = 0;
      clear.terminal.options.theme = { ...light, background: '#fdf6e3', clearBackground: true }; await frame(); out.toldAgain = clear.said.join('');
      clear.terminal.options.theme = { ...light, clearBackground: false }; await frame();
      out.off = clearShare(clear); out.back = compare(solid, clear);
    } finally { for (const [terminal, host] of views) { terminal.dispose(); host.remove(); } }
    return out;
  }, themes.terminal('catppuccin', 'dark'), themes.terminal('catppuccin', 'light'));
  if (process.env.WHITEBOX_SHOW_CHECK) console.log(JSON.stringify(result));
  for (const name of ['cells', 'selection', 'scrolled', 'changed', 'light']) assert(result[name].same && result[name].most <= 3, `${name}: a clear terminal draws the same as a solid one: ${JSON.stringify(result[name])}`);
  assert(result.clear > .6 && result.solid === 0, `the background is left out, and only there: ${JSON.stringify([result.clear, result.solid])}`);
  assert.match(result.answers[0], /\]10;rgb:cdcd\/d6d6\/f4f4[\s\S]*\]11;rgb:1e1e\/1e1e\/2e2e[\s\S]*\]12;rgb:f5f5\/e0e0\/dcdc/u);
  assert.equal(result.answers[1], result.answers[0], 'a program hears the whole colours');
  assert.deepEqual([result.told, result.toldAgain], ['\x1b[?997;2n', '\x1b[?997;2n']);
  assert.deepEqual([result.off, result.back.same, result.back.count], [0, true, 0], 'solid again, with nothing left of the clear one');
};
