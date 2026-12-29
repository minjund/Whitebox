'use strict';

const { app, BrowserWindow, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const checkTerminalRightEdge = require('./tests/terminal-right-edge');
const checkTerminalGlass = require('./tests/terminal-glass');
const workspace = path.resolve(__dirname, '..');
const root = process.env.WHITEBOX_GHOSTTY_APP_ROOT || workspace;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-ghostty-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.on('quit', () => {
  if (path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('whitebox-ghostty-')) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
});

app.whenReady().then(async () => {
  let win;
  let pty;
  const deadline = setTimeout(() => { console.error('Ghostty check timed out'); app.exit(1); }, 60_000);
  try {
    win = new BrowserWindow({ width: 1000, height: 600, show: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false } });
    const { applyCompletionBadge, badgePng } = require(path.join(root, 'src/terminalCompletionBadge'));
    for (const count of [1, 2, 12, 100]) {
      const icon = nativeImage.createFromBuffer(badgePng(count));
      assert.equal(icon.isEmpty(), false); assert.deepEqual(icon.getSize(), { width: 32, height: 32 });
      applyCompletionBadge({ app, window: win, nativeImage }, count);
      if (process.platform === 'darwin') assert.equal(app.getBadgeCount(), count);
    }
    applyCompletionBadge({ app, window: win, nativeImage }, 0);
    if (process.platform === 'darwin') assert.equal(app.getBadgeCount(), 0);
    console.log('PASS: native completion badge APIs and decoded numeric overlay images');
    const errors = [];
    win.webContents.on('console-message', event => {
      if (event.level === 'error') errors.push(event.message);
    });
    const csp = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)[0];
    const files = ['renderer/terminal-engine.js',
      'renderer/terminal-ime.js', 'renderer/terminal-workbench.js', 'renderer/terminal-events.js'];
    const html = path.join(profile, 'fixture.html');
    const url = file => pathToFileURL(path.join(root, file)).href;
    fs.writeFileSync(html, '<!doctype html><meta charset="utf-8">' + csp
      + `<link rel="stylesheet" href="${url('renderer/styles-terminal-engine.css')}">`
      + '<div id="terminalRuntimeMount" style="height:450px;width:920px"></div>'
      + files.map(file => `<script src="${url(file)}"></script>`).join(''));
    await win.loadFile(html);
    const evaluate = async (fn, ...args) => {
      const result = await win.webContents.executeJavaScript(`(async () => { try { return { value: await (${fn})(...${JSON.stringify(args)}) }; } catch (error) { return { error: error.stack }; } })()`, true);
      if (result.error) throw new Error(result.error);
      return result.value;
    };
    const engine = await evaluate(async () => {
      window.writes = [];
      window.WhiteboxI18n = { t: key => key };
      window.WhiteboxRendererUtils = { reportRecoverableError: (_label, error) => { throw error; } };
      window.whitebox = { terminalGet: async () => ({ replay: '', outputSequence: 0 }), terminalResize: async () => {},
        terminalWrite: async (_id, data) => { writes.push(data); return { deliveryState: 'accepted' }; } };
      window.testState = { terminals: new Map(), sessions: [], selectedId: 'test', platform: { id: 'win32' } };
      window.workbench = WhiteboxTerminalWorkbench({ $: selector => document.querySelector(selector), state: testState,
        notice: error => { throw new Error(error); }, xtermOptions: () => ({ cols: 80, rows: 20, scrollback: 200,
          fontFamily: 'Consolas, monospace', fontSize: 15, theme: { background: '#112233', foreground: '#ddeeff', cursor: '#ffcc00' } }) });
      window.entry = await workbench.ensureSessionTerminal({ id: 'test', type: 'agent', provider: 'codex' });
      entry.host.dataset.groupTerminal = 'true'; // Visible workspace pane input lease.
      window.term = entry.terminal;
      window.write = data => new Promise(resolve => term.write(data, resolve));
      window.delay = () => new Promise(resolve => setTimeout(resolve, 60));
      window.contents = () => Array.from({ length: term.buffer.active.length }, (_, y) => term.buffer.active.getLine(y)?.translateToString(true) || '').join('\n');
      return { name: WhiteboxTerminalEngine.name, wasm: Boolean(term.wasmTerm), canvas: Boolean(term.renderer.getCanvas()),
        xtermLoaded: typeof window.Terminal !== 'undefined' };
    });
    assert.deepEqual(engine, { name: 'ghostty', wasm: true, canvas: true, xtermLoaded: false });
    console.log('PASS: bundled Ghostty WASM loads under the production CSP with no xterm runtime');

    await checkTerminalRightEdge(evaluate, win.webContents);
    console.log('PASS: final CJK cells remain fully painted at multiple fonts, with and without scrollback');

    await checkTerminalGlass(evaluate);
    console.log('PASS: a terminal on glass draws every cell like a solid one, answers with its whole colours and leaves nothing behind');

    const alignment = await evaluate(async () => {
      const mount = document.querySelector('#terminalRuntimeMount');
      const canvas = term.renderer.getCanvas();
      const ratio = window.devicePixelRatio || 1;
      const offset = () => { const rect = canvas.getBoundingClientRect(); return [rect.left * ratio, rect.top * ratio]; };
      const aligned = () => offset().every(value => Math.abs(value - Math.round(value)) < 0.01);
      // Small panes get subpixel origins from wrapped headers and split percentages.
      mount.style.margin = '7.37px 0 0 10.31px';
      entry.fit.fit();
      const shifted = aligned();
      mount.style.margin = '';
      entry.fit.fit();
      return { shifted, restored: aligned(), transform: canvas.style.transform };
    });
    assert.deepEqual(alignment, { shifted: true, restored: true, transform: '' });
    console.log('PASS: terminal canvas snaps to device pixels at subpixel pane origins');

    // Zooming out at once (Cmd -) lowers devicePixelRatio. The canvas bitmap
    // must be redrawn for the new ratio, not stretched from the old one.
    const sharpness = async () => evaluate(async () => {
      await new Promise(resolve => setTimeout(resolve, 150));
      entry.fit.fit();
      const canvas = term.renderer.getCanvas(), ratio = window.devicePixelRatio;
      return { ratio, bitmap: canvas.width, expected: Math.round(parseFloat(canvas.style.width) * ratio), rendererRatio: term.renderer.devicePixelRatio };
    });
    for (const factor of [0.67, 1.25, 1]) {
      win.webContents.setZoomFactor(factor);
      const zoomed = await sharpness();
      assert.equal(zoomed.rendererRatio, zoomed.ratio, `zoom ${factor}: renderer follows devicePixelRatio`);
      assert.equal(zoomed.bitmap, zoomed.expected, `zoom ${factor}: canvas bitmap ${zoomed.bitmap} maps 1:1 to ${zoomed.expected} device pixels`);
    }
    console.log('PASS: terminal canvas stays sharp after zoom changes the device pixel ratio');

    // Moving the window between a small 1x monitor and a Retina 2x one. After
    // the window has been resized once, Chromium can change devicePixelRatio
    // with no resolution media query or resize event, and nothing calls fit().
    // The terminal must still redraw for the new ratio on its own.
    const display = win.webContents.debugger;
    display.attach('1.3');
    try {
      const settle = () => evaluate(async () => {
        await new Promise(resolve => setTimeout(resolve, 1200));
        const canvas = term.renderer.getCanvas(), ratio = window.devicePixelRatio, rect = canvas.getBoundingClientRect();
        return { ratio, rendererRatio: term.renderer.devicePixelRatio, bitmap: [canvas.width, canvas.height],
          shown: [Math.round(rect.width * ratio * 100) / 100, Math.round(rect.height * ratio * 100) / 100] };
      });
      const steps = [{ width: 1000, height: 600, deviceScaleFactor: 1 }, { width: 900, height: 560, deviceScaleFactor: 1 },
        { width: 900, height: 560, deviceScaleFactor: 2 }, { width: 900, height: 560, deviceScaleFactor: 1 },
        { width: 900, height: 560, deviceScaleFactor: 2 }, { width: 900, height: 560, deviceScaleFactor: 1.5 }];
      for (const step of steps) {
        await display.sendCommand('Emulation.setDeviceMetricsOverride', { ...step, mobile: false });
        const seen = await settle();
        const label = `${step.width}x${step.height} @${step.deviceScaleFactor}x`;
        assert.equal(seen.ratio, step.deviceScaleFactor, `${label}: emulated ratio applied`);
        assert.equal(seen.rendererRatio, seen.ratio, `${label}: renderer follows the display ratio without a resize`);
        // Layout sizes are in 1/64 CSS px, so a 1352 px bitmap can cover 1351.99 device px.
        // A truncated bitmap is a whole pixel short and still fails.
        seen.bitmap.forEach((size, axis) => assert(Math.abs(size - seen.shown[axis]) < 0.5,
          `${label}: canvas bitmap ${seen.bitmap.join('x')} maps 1:1 to the ${seen.shown.join('x')} device pixels it covers`));
      }
      await display.sendCommand('Emulation.clearDeviceMetricsOverride');
    } finally { display.detach(); }
    console.log('PASS: terminal canvas redraws when the window moves between 1x and 2x displays with no resize event');

    const vt = await evaluate(async () => {
      await write('한글😀 ABC\x1b[31m RED\x1b[0m');
      const unicode = contents();
      const before = term.buffer.active.getLine(0).getCell(0).getFgColor();
      term.options.theme = { background: '#f3f0ea', foreground: '#26221f', cursor: '#6254d9' };
      await write('\r\nTHEME');
      const color = term.buffer.active.getLine(1).getCell(0).getFgColor();
      await write('\x1b[?1049hALT');
      const alternate = term.buffer.active.type;
      await write('\x1b[?1049l');
      await write('\x1b[6n');
      await delay();
      return { unicode, before, color, alternate, normal: term.buffer.active.type, restored: contents(), responses: writes.join('') };
    });
    assert.match(vt.unicode, /한글😀 ABC RED/);
    assert.equal(vt.color, 0x26221f);
    assert.equal(vt.alternate, 'alternate');
    assert.equal(vt.normal, 'normal');
    assert.match(vt.restored, /한글😀 ABC RED/);
    assert.match(vt.responses, /\x1b\[\d+;\d+R/);
    console.log('PASS: Unicode, ANSI, theme changes, alternate screen and terminal replies');

    const recolored = await evaluate(async () => {
      const cell = () => { const { fg_r, fg_g, fg_b } = term.wasmTerm.getLine(0)[0]; return [fg_r, fg_g, fg_b]; };
      term.reset();
      term.options.theme = { ...term.options.theme, red: '#ff7b91' };
      await write('\x1b[31mR\x1b[0m'); await delay();
      const before = cell();
      term.options.theme = { ...term.options.theme, red: '#bc2f4a' };
      return { before, after: cell() };
    });
    assert.deepEqual(recolored, { before: [255, 123, 145], after: [188, 47, 74] }, 'text already on screen takes the new palette without new output');
    console.log('PASS: a theme change recolors ANSI text that is already printed');

    // Codex asks OSC 11 once at startup and never again: its dark surfaces must
    // not stay dark (with unreadable text) after a switch to the light theme.
    const stale = await evaluate(async () => {
      const canvas = term.renderer.getCanvas(), ratio = term.renderer.devicePixelRatio;
      const { width, height } = term.renderer.getMetrics();
      const cellPixels = column => [...canvas.getContext('2d').getImageData(Math.round(column * width * ratio), 0, Math.floor(width * ratio), Math.floor(height * ratio)).data];
      const look = () => {
        const surface = cellPixels(1).slice(0, 3), text = cellPixels(0);
        let darkest = 255, lightest = 0;
        for (let i = 0; i < text.length; i += 4) { darkest = Math.min(darkest, text[i]); lightest = Math.max(lightest, text[i]); }
        return { surface, darkest, lightest };
      };
      const dark = { ...term.options.theme, background: '#0c0c0c', foreground: '#d0d0d0' };
      const light = { ...dark, background: '#ffffff', foreground: '#242923' };
      const paint = () => write('\x1b[H\x1b[38;2;208;208;208;48;2;41;41;41mM  \x1b[0m');
      // The canvas is painted on the renderer's own schedule: a slow machine
      // can still show the previous picture after a fixed wait. Wait (up to 3 s)
      // for the surface to move off the picture before, then read it settled.
      const after = async previous => {
        const start = Date.now();
        while (String(look().surface) === String(previous) && Date.now() - start < 3000) await delay();
        await delay();
        return look();
      };
      term.reset(); term.options.theme = dark;
      await write('\x1b[?25l\x1b]11;?\x07'); await paint();
      const started = await after([12, 12, 12]); // the dark background #0c0c0c, before the cell is painted
      term.options.theme = light;
      const switched = await after(started.surface);
      term.options.theme = dark;
      const back = await after(switched.surface);
      term.options.theme = light;
      const relit = await after(back.surface);
      await write('\x1b]11;?\x07'); await paint();
      const chosen = await after(relit.surface);
      await write('\x1b[?25h');
      return { started, switched, back, chosen };
    });
    assert.deepEqual(stale.started.surface, [41, 41, 41]);
    assert.ok(stale.switched.surface.every(value => value > 225), `a stale dark surface turns light: ${stale.switched.surface}`);
    assert.ok(stale.switched.darkest < 130, `text on it turns dark: ${stale.switched.darkest}`);
    assert.deepEqual(stale.back, stale.started, 'back in its own theme the app is painted as it asked');
    assert.deepEqual(stale.chosen.surface, [41, 41, 41], 'an app that knows the theme is light may still paint a dark surface');
    console.log('PASS: surfaces painted for the other theme follow a theme change when the app does not');

    // A plain shell never asks for the colors: what it writes is drawn as is,
    // low contrast included, in both themes and across theme changes.
    const drawn = await evaluate(async () => {
      const dark = { ...term.options.theme, background: '#0c0c0c', foreground: '#d0d0d0', brightBlack: '#3a3a40', blue: '#1c2f6b', white: '#e6e6ea' };
      const light = { ...dark, background: '#ffffff', foreground: '#242923' };
      const hex = value => [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16));
      // Colors handed to the canvas for one cell, and the cell as it was written.
      const look = column => {
        const cell = term.wasmTerm.getLine(0)[column], shown = term.adaptCell(cell);
        const rgb = value => [[value.fg_r, value.fg_g, value.fg_b], [value.bg_r, value.bg_g, value.bg_b]];
        return { same: shown === cell, written: rgb(cell), shown: rgb(shown) };
      };
      const fills = [];
      const context = term.renderer.getCanvas().getContext('2d'), fillText = context.fillText;
      context.fillText = function (text, ...rest) { fills.push([text, this.fillStyle]); return fillText.call(this, text, ...rest); };
      const painted = () => { fills.length = 0; term.refresh(); return Object.fromEntries(fills.filter(([text]) => 'ABCDE'.includes(text))); };
      // Bright black, blue, dim truecolor, text on a dark and on a light surface.
      const shell = '\x1b[H\x1b[90mA\x1b[34mB\x1b[0;38;2;40;44;52mC\x1b[38;2;70;70;70;48;2;41;41;41mD\x1b[38;2;200;200;200;47mE\x1b[0m';
      const codex = '\x1b[H\x1b[38;2;208;208;208;48;2;41;41;41mM  \x1b[0m\x1b[38;2;60;60;60mP\x1b[0m';
      const view = () => [0, 1, 2, 3, 4].map(look);
      const replay = async data => { term.suppressResponses = true; try { await write(data); } finally { term.suppressResponses = false; } };
      try {
        term.reset(); term.options.theme = dark;
        await write(shell);
        const plain = { cells: view(), text: painted(), expected: { A: dark.brightBlack, B: dark.blue, C: '#282c34', D: '#464646', E: '#c8c8c8' } };
        term.options.theme = light;
        const plainLight = view();
        term.options.theme = dark;
        const plainBack = { cells: view(), text: painted() };
        term.reset(); await replay(shell);
        const plainReplay = view();

        // Codex in a rebuilt view: the replay holds its query, not the answer.
        term.reset(); term.options.theme = light;
        await replay('\x1b[?25l\x1b]11;?\x07' + codex);
        const codexLight = look(1);
        term.options.theme = dark;
        const codexDark = [look(1), look(3)];
        await replay('\x1b[H\x1b[38;2;30;30;30;48;2;240;240;240mL\x1b[0m');
        const lightSurface = look(0);
        await write('\x1b[?25h');
        return { plain, plainLight, plainBack, plainReplay, codexLight, codexDark, lightSurface, blue: hex(dark.blue) };
      } finally { delete context.fillText; term.reset(); }
    });
    assert.deepEqual(drawn.plain.text, drawn.plain.expected, 'dark theme: plain shell text reaches the canvas as written');
    assert.deepEqual(drawn.plain.cells[1].shown[0], drawn.blue);
    for (const [name, cells] of Object.entries({ dark: drawn.plain.cells, light: drawn.plainLight, 'dark again': drawn.plainBack.cells, replayed: drawn.plainReplay })) {
      assert.deepEqual(cells.map(cell => cell.same), [true, true, true, true, true], `plain shell cells are untouched: ${name}`);
    }
    assert.deepEqual(drawn.plainBack.text, drawn.plain.expected, 'and still are after a switch to light and back');
    console.log('PASS: a plain shell is drawn exactly as written: ANSI and truecolor, both themes, after a switch and a replay');
    assert.deepEqual(drawn.codexLight.written[1], [41, 41, 41]);
    assert.ok(drawn.codexLight.shown[1].every(value => value > 225), `a replayed Codex surface turns light: ${drawn.codexLight.shown[1]}`);
    assert.deepEqual(drawn.codexDark.map(cell => cell.same), [true, true], 'in the dark theme a replayed app keeps its dark surface and dim text');
    assert.ok(drawn.lightSurface.shown[1].every(value => value < 80), `a replayed light surface turns dark: ${drawn.lightSurface.shown[1]}`);

    // A view rebuilt from a replay without the query still knows the answer.
    const rebuilt = await evaluate(async () => {
      const themed = background => ({ ...term.options.theme, background });
      const session = { id: 'rebuilt', type: 'agent', provider: 'codex', replay: '' };
      const first = await workbench.ensureSessionTerminal(session);
      first.terminal.options.theme = themed('#0c0c0c');
      await new Promise(resolve => first.terminal.write('\x1b]11;?\x07', resolve));
      workbench.releaseTerminal('rebuilt');
      const second = await workbench.ensureSessionTerminal({ ...session, replay: '\x1b[H\x1b[48;2;41;41;41m  \x1b[0m' });
      second.terminal.options.theme = themed('#ffffff');
      const { bg_r, bg_g, bg_b } = second.terminal.adaptCell(second.terminal.wasmTerm.getLine(0)[1]);
      workbench.releaseTerminal('rebuilt'); writes.length = 0;
      return { fresh: first !== second, surface: [bg_r, bg_g, bg_b] };
    });
    assert.equal(rebuilt.fresh, true);
    assert.ok(rebuilt.surface.every(value => value > 225), `a rebuilt view adapts a stale surface: ${rebuilt.surface}`);
    console.log('PASS: a replayed Codex keeps its adapted surfaces, with its color query in the replay or cut off');

    // The hooks exist in the pinned engine. A later engine without them must
    // cost only the adaptation, never the terminal.
    const hooks = await evaluate(async () => {
      const pinned = Object.getPrototypeOf(term.renderer);
      const host = document.createElement('div'); host.style.cssText = 'height:200px;width:400px'; document.body.append(host);
      const other = new WhiteboxTerminalEngine.Terminal({ cols: 20, rows: 4, theme: { background: '#ffffff', foreground: '#242923' } });
      const open = other.backend.open.bind(other.backend);
      other.backend.open = element => {
        open(element);
        const real = other.backend.renderer;
        other.backend.renderer = new Proxy(real, { get: (target, key) => {
          if (key === 'renderCellText' || key === 'renderCellBackground') return undefined;
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        } });
      };
      try {
        other.open(host);
        await new Promise(resolve => other.write('OPEN', resolve));
        return { pinned: [typeof pinned.renderCellBackground, typeof pinned.renderCellText], patched: Object.hasOwn(term.renderer, 'renderCellText'),
          text: other.buffer.active.getLine(0).translateToString(true), canvas: Boolean(host.querySelector('canvas')) };
      } finally { other.dispose(); host.remove(); }
    });
    assert.deepEqual(hooks, { pinned: ['function', 'function'], patched: true, text: 'OPEN', canvas: true });
    console.log('PASS: the pinned renderer has the cell hooks, and a renderer without them still opens a terminal');

    // Claude Code's "auto" theme writes OSC 11 ? then DA1 in one chunk and
    // treats the DA1 reply as "no color answer". Without an answer it falls
    // back to an inherited COLORFGBG and can pick its light theme.
    const colorQueries = await evaluate(async () => {
      const ask = async (...chunks) => {
        writes.length = 0;
        for (const chunk of chunks) await write(chunk);
        await delay();
        return writes.join('');
      };
      term.reset();
      term.options.theme = { background: '#0c0c0c', foreground: '#d0d0d0', cursor: '#dddddd', red: '#ff7b91' };
      const claude = await ask('\x1b]11;?\x07\x1b[c');
      const split = await ask('\x1b]1', '1;?\x1b', '\\');
      const bytes = await ask(new TextEncoder().encode('\x1b]10;?;?\x07'));
      const palette = await ask('\x1b]4;1;?;196;?;300;?\x1b\\');
      const scheme = await ask('\x1b[?996n');
      const notSet = await ask('\x1b]11;#f9f9f7\x07\x1b]111\x07');
      await write('\x1b[?2031h'); writes.length = 0;
      term.options.theme = { background: '#f3f0ea', foreground: '#26221f', cursor: '#6254d9' };
      await delay();
      const pushed = writes.join('');
      const light = await ask('\x1b]11;?\x1b\\');
      await write('\x1b[?2031l');
      term.suppressResponses = true;
      const replay = await ask('\x1b]11;?\x07');
      term.suppressResponses = false;
      term.options.disableStdin = true;
      const readOnly = await ask('\x1b]11;?\x07');
      term.options.disableStdin = false;
      return { claude, split, bytes, palette, scheme, notSet, pushed, light, replay, readOnly };
    });
    assert.equal(colorQueries.claude, '\x1b]11;rgb:0c0c/0c0c/0c0c\x07\x1b[?62;22c', 'OSC 11 is answered once, before the DA1 sentinel');
    assert.equal(colorQueries.split, '\x1b]11;rgb:0c0c/0c0c/0c0c\x1b\\', 'a query split across PTY chunks keeps its ST terminator');
    assert.equal(colorQueries.bytes, '\x1b]10;rgb:d0d0/d0d0/d0d0\x07\x1b]11;rgb:0c0c/0c0c/0c0c\x07');
    assert.equal(colorQueries.palette, '\x1b]4;1;rgb:ffff/7b7b/9191\x1b\\\x1b]4;196;rgb:ffff/0000/0000\x1b\\');
    assert.equal(colorQueries.scheme, '\x1b[?997;1n');
    assert.equal(colorQueries.notSet, '');
    assert.equal(colorQueries.pushed, '\x1b[?997;2n', 'subscribed apps hear a dark-to-light terminal change');
    assert.equal(colorQueries.light, '\x1b]11;rgb:f3f3/f0f0/eaea\x1b\\');
    assert.deepEqual([colorQueries.replay, colorQueries.readOnly], ['', '']);
    const { terminalEnvironment } = require(path.join(root, 'src/terminalManager'));
    const launchingTerminalColors = process.env.COLORFGBG;
    process.env.COLORFGBG = '0;15';
    try { assert.equal(terminalEnvironment().COLORFGBG, undefined, 'a light launching terminal does not describe Whitebox panes'); }
    finally { if (launchingTerminalColors === undefined) delete process.env.COLORFGBG; else process.env.COLORFGBG = launchingTerminalColors; }
    console.log('PASS: OSC 10/11/4 and color-scheme queries report the painted colors before DA1; COLORFGBG is not inherited');

    const scroll = await evaluate(async () => {
      term.reset();
      await write(Array.from({ length: 100 }, (_, i) => `line-${i}`).join('\r\n'));
      const base = term.buffer.active.baseY;
      term.scrollToLine(12);
      const anchor = term.buffer.active.viewportY;
      await write('\r\nnew-output');
      const retained = term.buffer.active.viewportY;
      term.scrollToBottom();
      term.selectAll();
      const selected = term.getSelection();
      term.reset();
      await write('after-reset');
      term.selectAll();
      return { base, anchor, retained, selected, reset: term.getSelection(), resetBase: term.buffer.active.baseY };
    });
    assert(scroll.base > 50);
    assert.equal(scroll.anchor, 12);
    assert.equal(scroll.retained, 12);
    assert.match(scroll.selected, /line-0/);
    assert.match(scroll.reset, /after-reset/);
    assert.doesNotMatch(scroll.reset, /line-99/);
    assert.equal(scroll.resetBase, 0);
    console.log('PASS: scrollback retention, selection and reset without stale WASM references');

    const selection = await evaluate(async () => {
      term.reset(); await write('한글 😀  \r\n   \r\nnext');
      term.selectLines(0, 2);
      const forward = term.getSelection();
      const native = term.backend.selectionManager.getSelection();
      term.setSelection({ col: 3, absoluteRow: 2 }, { col: 0, absoluteRow: 0 });
      const reverse = term.getSelection();
      term.select(4, 0, 4);
      const partial = term.getSelection();
      term.clearSelection();
      return { forward, native, reverse, partial, cleared: term.getSelection() };
    });
    assert.deepEqual(selection, { forward: '한글 😀  \n   \nnext', native: '한글 😀  \n   \nnext',
      reverse: '한글 😀  \n   \nnext', partial: ' 😀 ', cleared: '' });
    console.log('PASS: forward, reverse, partial and native selection preserve printed spaces, blank lines and wide Unicode');

    const ime = await evaluate(async () => {
      term.reset(); term.clearSelection(); term.focus(); writes.length = 0;
      const compose = (type, data) => term.textarea.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
      term.textarea.value = '';
      compose('compositionstart', '');
      term.textarea.value = '한'; compose('compositionupdate', '한');
      const preeditSent = writes.join('');
      // Composition painting is coalesced to the next frame; input ownership
      // above stays synchronous and must still emit no uncommitted text.
      await new Promise(resolve => requestAnimationFrame(resolve));
      const visible = term.element.querySelector('.whitebox-ime-view').style.display !== 'none';
      compose('compositionend', '한');
      term.textarea.dispatchEvent(new InputEvent('input', { data: '한', inputType: 'insertText', bubbles: true }));
      await delay();
      const committed = writes.join('');
      term.textarea.value = ''; writes.length = 0;
      compose('compositionstart', '');
      term.textarea.value = '취소'; compose('compositionupdate', '취소');
      term.textarea.value = ''; compose('compositionend', '');
      await delay();
      return { preeditSent, visible, committed, cancelled: writes.join(''), focused: document.activeElement === term.textarea };
    });
    assert.deepEqual(ime, { preeditSent: '', visible: true, committed: '한', cancelled: '', focused: true });
    console.log('PASS: Korean preedit, exactly-once commit, cancellation and textarea focus');

    const hidden = await evaluate(async () => {
      const raf = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0;
      try {
        await write('\r\nhidden-output');
        return contents().includes('hidden-output');
      } finally { window.requestAnimationFrame = raf; }
    });
    assert.equal(hidden, true);
    assert.deepEqual(errors, []);
    console.log('PASS: write completion does not depend on animation frames');
    const disposed = await evaluate(async () => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const temporary = new WhiteboxTerminalEngine.Terminal(); temporary.open(host);
      const completion = new Promise(resolve => temporary.write('accepted', () => temporary.write('late replay chunk', resolve)));
      temporary.dispose();
      await completion;
      const cleaned = host.children.length === 0;
      host.remove();
      return cleaned;
    });
    assert.equal(disposed, true);
    console.log('PASS: disposal releases the surface and completes in-flight replay callbacks');

    const keyboard = await evaluate(async () => {
      term.reset(); writes.length = 0;
      const key = (key, code, modifiers = {}) => term.textarea.dispatchEvent(new KeyboardEvent('keydown',
        { key, code, bubbles: true, cancelable: true, ...modifiers }));
      key('a', 'KeyA'); key('Tab', 'Tab', { shiftKey: true }); key('c', 'KeyC', { ctrlKey: true });
      await delay();
      return writes.splice(0).join('');
    });
    assert.equal(keyboard, 'a\x1b[Z\x03');
    const mouse = await evaluate(async () => {
      await write('\x1b[?1000h\x1b[?1006h');
      writes.length = 0;
      const canvas = term.renderer.getCanvas();
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, clientX: rect.left + 12,
        clientY: rect.top + 12, bubbles: true, cancelable: true }));
      await delay();
      const result = writes.splice(0).join('');
      await write('\x1b[?1000l\x1b[?1006l');
      return result;
    });
    assert.match(mouse, /\x1b\[<64;\d+;\d+M/);
    console.log('PASS: native key encoding, Shift+Tab, Ctrl+C and SGR mouse wheel');

    const trackpad = await evaluate(async () => {
      term.reset(); await write(Array.from({ length: 150 }, (_, i) => `trackpad-${i}\r\n`).join(''));
      const canvas = term.renderer.getCanvas(), rect = canvas.getBoundingClientRect();
      const height = term.renderer.getMetrics().height;
      const wheel = (deltaY, deltaMode = 0) => canvas.dispatchEvent(new WheelEvent('wheel', {
        deltaY, deltaMode, clientX: rect.left + 12, clientY: rect.top + 12, bubbles: true, cancelable: true,
      }));
      term.scrollToLine(50);
      for (let i = 0; i < 101; i++) wheel(-height / 100);
      const normal = 50 - term.buffer.active.viewportY;
      await write('\x1b[?1000h\x1b[?1006h'); writes.length = 0;
      for (let i = 0; i < 101; i++) wheel(-height / 100);
      await delay();
      const tracking = writes.splice(0).join('').match(/\x1b\[<64;/g)?.length || 0;
      wheel(-3, 1);
      await delay();
      const mouseLines = writes.splice(0).join('').match(/\x1b\[<64;/g)?.length || 0;
      await write('\x1b[?1000l\x1b[?1006l\x1b[?1049h'); writes.length = 0;
      for (let i = 0; i < 101; i++) wheel(-height / 100);
      await delay();
      const alternate = writes.splice(0).join('').match(/\x1b\[A/g)?.length || 0;
      await write('\x1b[?1049l');
      return { normal, tracking, mouseLines, alternate };
    });
    for (const mode of ['normal', 'tracking', 'alternate']) assert.equal(trackpad[mode], 1, `${mode}: subpixel events must not accelerate`);
    assert.equal(trackpad.mouseLines, 3, 'line-mode mouse preserves its declared distance');
    console.log('PASS: trackpad subpixel distance, mouse lines and alternate-screen scrolling');

    const archivedScroll = await evaluate(async () => {
      term.scrollToLine(50); term.options.disableStdin = true;
      await write('\x1b[?1000h\x1b[?1006h'); writes.length = 0;
      const canvas = term.renderer.getCanvas(), rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -3, deltaMode: 1,
        clientX: rect.left + 12, clientY: rect.top + 12, bubbles: true, cancelable: true }));
      await delay();
      const result = { viewport: term.buffer.active.viewportY, sent: writes.splice(0).join('') };
      term.options.disableStdin = false; await write('\x1b[?1000l\x1b[?1006l');
      return result;
    });
    assert.equal(archivedScroll.viewport, 47, 'read-only archives scroll locally even when replay enabled mouse tracking');
    assert.equal(archivedScroll.sent, '', 'reading an archive never sends mouse input to a stopped process');
    console.log('PASS: read-only archived scrollback ignores live mouse protocols and sends no input');

    await evaluate(async () => { term.reset(); await write(''); writes.length = 0; });
    const nodePty = require(path.join(root, 'node_modules/node-pty'));
    pty = nodePty.spawn(process.platform === 'win32' ? 'powershell.exe' : '/bin/sh',
      process.platform === 'win32' ? ['-NoLogo', '-NoProfile'] : [],
      { cols: 80, rows: 20, cwd: profile, env: { ...process.env }, useConpty: process.platform === 'win32' });
    let outputQueue = Promise.resolve();
    const outputSubscription = pty.onData(data => {
      outputQueue = outputQueue.then(() => evaluate(async value => { await write(value); }, data));
    });
    const ptyExit = new Promise(resolve => pty.onExit(resolve));
    const command = process.platform === 'win32'
      ? "[Console]::WriteLine(('WHITEBOX_'+'GHOSTTY_'+(6*7)))"
      : "printf 'WHITEBOX_%s_%s\\n' GHOSTTY 42";
    const input = await evaluate(async command => {
      term.paste(command);
      term.input('\r', true);
      await delay();
      return writes.splice(0).join('');
    }, command);
    pty.write(input);
    const until = Date.now() + 15000;
    let executed = false;
    while (Date.now() < until) {
      await outputQueue;
      if (await evaluate(() => contents().includes('WHITEBOX_GHOSTTY_42'))) { executed = true; break; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(executed, 'The real shell did not produce the computed marker through Ghostty');
    pty.resize(94, 26);
    await evaluate(async () => { term.resize(94, 26); await delay(); });
    pty.write('exit\r');
    await Promise.race([ptyExit, new Promise((_, reject) => setTimeout(() => reject(new Error('PTY exit timed out')), 5000))]);
    outputSubscription.dispose();
    await outputQueue;
    pty = null;
    assert.deepEqual(errors, []);
    console.log(`PASS: real ${process.platform === 'win32' ? 'Windows PowerShell/ConPTY' : 'POSIX PTY'} input, computed output, resize and confirmed exit`);
    const output = path.join(workspace, 'artifacts', 'ghostty-terminal');
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'terminal.png'), (await win.webContents.capturePage()).toPNG());
  } catch (error) {
    console.error(error.stack || error);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    pty?.kill();
    win?.destroy();
    app.exit(process.exitCode || 0);
  }
});
