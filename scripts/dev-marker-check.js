'use strict';

// Run with: node scripts/dev-marker-check.js
// Starts this checkout's app with a temporary home and data folder, keeps its
// windows invisible and unfocused, and checks the development app's title and
// marker in the main and a pulled-out terminal window, in both themes, at the
// normal and minimum width. Screenshots go to artifacts/dev-marker/.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');

// Every process working inside the folder. Command lines do not show this: the
// terminal host replaces its own with "Whitebox Terminal Host".
function processesIn(folder) {
  let listing = '';
  try { listing = execFileSync('lsof', ['-a', '-d', 'cwd', '-Fpn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (error) { if (!error.stdout) throw error; listing = error.stdout; } // lsof exits 1 for processes it may not read
  let pid = 0;
  return listing.split('\n').flatMap(line => {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    return line.startsWith(`n${folder}/`) && pid !== process.pid ? [pid] : [];
  });
}

// The terminal host and its shells outlive the app. The host records its pid in
// the data folder, so this must run before the folder is removed.
async function stopLeftovers(folder) {
  const pids = () => {
    let host = [];
    try { host = [JSON.parse(fs.readFileSync(path.join(folder, 'data', 'terminal-host.json'), 'utf8')).pid]; } catch {}
    return [...new Set([...host, ...processesIn(folder)])].filter(pid => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    });
  };
  const stopping = pids();
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    for (const pid of stopping) { try { process.kill(pid, signal); } catch {} }
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (!stopping.some(pid => { try { process.kill(pid, 0); return true; } catch { return false; } })) return processesIn(folder);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  return pids();
}

if (!process.versions.electron) {
  const temporary = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'wbdm-'));
  console.log(`temporary folder: ${temporary}`);
  const home = path.join(temporary, 'home');
  fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
  // Built from nothing, so no variable of a running Whitebox or AI CLI reaches the app.
  const environment = {
    HOME: home, CFFIXED_USER_HOME: home, USERPROFILE: home, TMPDIR: `${temporary}/`, TMUX_TMPDIR: temporary,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin', SHELL: '/bin/zsh', LANG: 'ko_KR.UTF-8',
    WHITEBOX_TEST_INSTANCE: '1', WHITEBOX_BRIDGE_HOME: home, DEV_MARKER_TEMPORARY: temporary,
  };
  const child = spawn(require('electron'), [__filename, `--user-data-dir=${path.join(temporary, 'data')}`], { cwd: root, env: environment, stdio: 'inherit' });
  child.on('exit', async code => {
    const left = await stopLeftovers(temporary);
    if (left.length) console.error(`Still running under ${temporary}: ${left.join(', ')}`);
    else fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(left.length ? 1 : code ?? 1);
  });
} else {
  run();
}

function run() {
  const { app, BrowserWindow, Notification, nativeImage } = require('electron');
  const temporary = process.env.DEV_MARKER_TEMPORARY;
  assert.ok(temporary && process.env.HOME.startsWith(temporary) && process.env.WHITEBOX_TEST_INSTANCE === '1', 'run this with node, not electron');
  const output = path.join(root, 'artifacts', 'dev-marker');
  fs.mkdirSync(output, { recursive: true });

  const prototype = BrowserWindow.prototype;
  const quiet = window => { window.setOpacity(0); window.setIgnoreMouseEvents(true); window.setFocusable(false); };
  const showInactive = prototype.showInactive;
  prototype.show = prototype.showInactive = function show() { quiet(this); return showInactive.call(this); };
  prototype.focus = prototype.moveTop = () => {};
  app.focus = () => {};
  Notification.prototype.show = () => {};
  app.whenReady().then(() => app.dock?.hide());

  require('../main');

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (check, label) => {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const value = await check();
      if (value) return value;
      await wait(100);
    }
    throw new Error(`Timed out: ${label}`);
  };
  const pageWindow = name => until(() => BrowserWindow.getAllWindows().find(window => !window.isDestroyed()
    && window.webContents.getURL().split('?')[0].endsWith(`/renderer/${name}`) && !window.webContents.isLoadingMainFrame()), name);
  const evaluate = (window, code) => window.webContents.executeJavaScript(code);
  const shot = async (window, name) => {
    const file = path.join(output, `${name}.png`);
    fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG());
    console.log(file);
  };

  // What the marker looks like to a person: where it is and what it sits on.
  const inspect = window => evaluate(window, `(() => {
    const marker = document.querySelector('.wb-dev-marker');
    const box = marker.getBoundingClientRect();
    const covered = [...document.querySelectorAll('button, input, a, [role=tab]')].filter(control => {
      // What is scrolled out of the canvas is not drawn at its place.
      const place = control.getBoundingClientRect(), canvas = control.closest('#wbCanvas')?.getBoundingClientRect();
      const other = canvas ? { left: place.left, right: place.right, top: Math.max(place.top, canvas.top), bottom: Math.min(place.bottom, canvas.bottom), width: place.width, height: Math.max(0, Math.min(place.bottom, canvas.bottom) - Math.max(place.top, canvas.top)) } : place;
      return other.width && other.height && other.left < box.right && other.right > box.left && other.top < box.bottom && other.bottom > box.top
        && getComputedStyle(control).visibility !== 'hidden';
    }).map(control => control.outerHTML.slice(0, 80));
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { text: marker.textContent, tooltip: marker.title, covered, onTop: top === marker,
      inside: box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
      clipped: marker.scrollWidth > marker.clientWidth + 1, focusable: marker.tabIndex >= 0,
      count: document.querySelectorAll('.wb-dev-marker').length, edges: document.querySelectorAll('.wb-dev-edge').length };
  })()`);

  async function iconSheet() {
    const sizes = [16, 18, 32, 36, 64, 128];
    const load = file => nativeImage.createFromPath(path.join(root, file));
    // The pictures inside the Windows icon, read out by hand: macOS cannot open .ico.
    const ico = fs.readFileSync(path.join(root, 'assets', 'dev', 'icon.ico'));
    const entries = new Map(Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
      const at = 6 + index * 16;
      const offset = ico.readUInt32LE(at + 12);
      return [ico[at] || 256, nativeImage.createFromBuffer(ico.subarray(offset, offset + ico.readUInt32LE(at + 8)))];
    }));
    const resized = file => size => load(file).resize({ width: size, height: size, quality: 'best' });
    const icons = [['installed', resized('build/icon.png')], ['dev', resized('assets/dev/icon.png')], ['dev .ico', size => entries.get(size)]];
    const cell = (image, size) => (image ? `<td><img src="${image.toDataURL()}" style="width:${Math.max(128, size)}px;image-rendering:pixelated"><br><img src="${image.toDataURL()}" style="width:${size}px"></td>` : '<td>-</td>');
    const rows = icons.map(([label, at]) => `<tr><th>${label}</th>${sizes.map(size => cell(at(size), size)).join('')}</tr>`);
    const html = `<style>body{margin:16px;font:13px sans-serif;background:#8a8a8a}td{padding:8px;text-align:center;vertical-align:top}</style><table><tr><th></th>${sizes.map(size => `<th>${size}px (enlarged / actual)</th>`).join('')}</tr>${rows.join('')}</table>`;
    const window = new BrowserWindow({ width: 1100, height: 940, show: false, useContentSize: true });
    const file = path.join(temporary, 'icons.html');
    fs.writeFileSync(file, html);
    await window.loadFile(file);
    window.showInactive();
    await wait(600);
    await shot(window, 'icons-small-sizes');
    window.destroy();
  }

  async function check() {
    const main = await pageWindow('index.html');
    await until(() => evaluate(main, `Boolean(document.querySelector('.wb-status > .wb-dev-marker'))`), 'main marker');
    await evaluate(main, `window.WhiteboxI18n.setLocale('ko')`);
    const id = await evaluate(main, `(async () => {
      const bootstrap = await window.whitebox.bootstrap();
      const session = await window.whitebox.terminalCreate({ type: bootstrap.platform.localShell, cwd: bootstrap.terminalWorkspace.homeCwd, cols: 100, rows: 30, creationId: 'workspace:' + crypto.randomUUID() });
      return session.id;
    })()`);
    await wait(1500);
    await evaluate(main, `window.whitebox.terminalWindowOpen(${JSON.stringify(id)}, { title: 'zsh' })`);
    const detached = await pageWindow('detached.html');
    await until(() => evaluate(detached, `Boolean(document.querySelector('.wb-detached-head > .wb-dev-marker'))`), 'detached marker');

    for (const theme of ['dark', 'light']) {
      await evaluate(main, `window.WhiteboxTheme.setTheme(${JSON.stringify(theme)})`);
      for (const [width, size] of [['normal', [[1600, 980], [760, 480]]], ['min', [[360, 520], [360, 220]]]]) {
        for (const [index, [label, window]] of [['main', main], ['detached', detached]].entries()) {
          window.setSize(...size[index]);
          await wait(900);
          const state = await inspect(window);
          assert.equal(await evaluate(window, 'document.documentElement.dataset.theme'), theme, `${label} theme`);
          assert.deepEqual({ count: state.count, edges: state.edges, covered: state.covered, onTop: state.onTop, inside: state.inside, clipped: state.clipped, focusable: state.focusable },
            { count: 1, edges: 1, covered: [], onTop: true, inside: true, clipped: false, focusable: false }, `${label} ${theme} ${width}`);
          assert.ok(state.tooltip.includes(root), `${label} tooltip names the source folder: ${state.tooltip}`);
          await shot(window, `${label}-${theme}-${width}`);
        }
      }
    }

    for (const [locale, text] of [['en', 'DEV BUILD'], ['zh-CN', '开发版'], ['ko', '개발 버전']]) {
      await evaluate(main, `window.WhiteboxI18n.setLocale(${JSON.stringify(locale)})`);
      assert.equal((await inspect(main)).text, text, locale);
    }
    console.log(`tooltip: ${JSON.stringify((await inspect(main)).tooltip)}`);

    // A click must leave the focus where it was.
    assert.equal(await evaluate(main, `(() => {
      const input = document.querySelector('#wbProjectSearch');
      input.focus();
      const before = document.activeElement;
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      document.querySelector('.wb-dev-marker').dispatchEvent(event);
      return event.defaultPrevented && document.activeElement === before;
    })()`), true, 'the marker takes no focus');

    console.log(`titles: main=${JSON.stringify(main.getTitle())} detached=${JSON.stringify(detached.getTitle())} document=${JSON.stringify(await evaluate(main, 'document.title'))}`);
    assert.match(main.getTitle(), /^Whitebox Dev · /, 'main window title');
    assert.match(detached.getTitle(), / · Whitebox Dev$/, 'terminal window title');

    await iconSheet();
    await evaluate(main, `window.whitebox.terminalClose(${JSON.stringify(id)})`).catch(error => console.error(`terminal close: ${error.message}`));
    console.log('dev marker check passed');
  }

  const deadline = setTimeout(() => { console.error('dev marker check timed out'); app.exit(1); }, 90_000);
  app.whenReady().then(check).then(() => 0, error => { console.error(error.stack); return 1; }).then(code => {
    clearTimeout(deadline);
    app.exit(code);
  });
}
