'use strict';
// A terminal pulled out into a window of its own (src/detachedTerminals.js):
// where a remembered window opens again, which window gets which output, who
// may drive which terminal, and that closing puts the terminal back while
// quitting keeps the window for the next start.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { DetachedTerminals, visibleBounds, boundsAtPoint } = require('../../src/detachedTerminals');

const primary = { workArea: { x: 0, y: 25, width: 1440, height: 875 } };
const second = { workArea: { x: 1440, y: 0, width: 1920, height: 1080 } };

// A window remembered on a monitor that is still there opens there.
assert.deepEqual(visibleBounds({ x: 1600, y: 100, width: 800, height: 500 }, [primary, second], primary), { x: 1600, y: 100, width: 800, height: 500 });
// The monitor is gone: centred on the main display instead of off screen.
const moved = visibleBounds({ x: 1600, y: 100, width: 800, height: 500 }, [primary], primary);
assert.deepEqual(moved, { x: 320, y: 213, width: 800, height: 500 });
// A header above the top of every screen cannot be grabbed: moved too.
assert.notEqual(visibleBounds({ x: 100, y: -200, width: 800, height: 500 }, [primary], primary).y, -200);
// A new window opens with its header under the pointer, the pane's size.
assert.deepEqual(boundsAtPoint({ x: 700, y: 300 }, { width: 900, height: 600 }, [primary], primary), { x: 540, y: 285, width: 900, height: 600 });

let nextId = 1;
class FakeWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options; this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
    this.destroyed = false; this.maximized = false; this.sent = []; this.visible = true;
    const page = new EventEmitter();
    this.webContents = Object.assign(page, { id: nextId++, sent: this.sent, send: (channel, payload) => this.sent.push([channel, payload]), isDestroyed: () => this.destroyed, isLoadingMainFrame: () => false, setWindowOpenHandler() {} });
  }
  loadURL(url) { this.url = url; }
  isDestroyed() { return this.destroyed; }
  isMaximized() { return this.maximized; }
  isMinimized() { return false; }
  isVisible() { return this.visible; }
  getBounds() { return { ...this.bounds }; }
  getNormalBounds() { return { ...this.bounds }; }
  getContentBounds() { return { ...this.bounds, y: this.bounds.y + 28, height: this.bounds.height - 28 }; }
  setBounds(bounds) { this.bounds = { ...this.bounds, ...bounds }; this.emit('move'); }
  setTitle(title) { this.title = title; }
  setBackgroundColor(color) { this.backgroundColor = color; }
  setTitleBarOverlay(overlay) { this.overlay = overlay; }
  setMenuBarVisibility() {}
  show() { this.visible = true; this.shownInactive = false; } focus() { this.focused = true; } restore() {}
  showInactive() { this.visible = true; this.shownInactive = true; }
  hide() { this.visible = false; }
  setIgnoreMouseEvents(value) { this.ignoresMouse = value; }
  setAlwaysOnTop(value) { this.alwaysOnTop = value; }
  destroy() { this.close(); }
  maximize() { this.maximized = true; } unmaximize() { this.maximized = false; }
  close() { if (this.destroyed) return; this.destroyed = true; this.emit('closed'); }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-terminal-windows-'));
const storeFile = path.join(dir, 'terminal-windows.json');
const main = new FakeWindow({ x: 0, y: 25, width: 1200, height: 800 });
const changes = [], hovers = [], drops = [];
let dropAnswer = true;
const make = () => new DetachedTerminals({
  BrowserWindow: FakeWindow,
  screen: { getAllDisplays: () => [primary, second], getPrimaryDisplay: () => primary },
  storeFile, preload: '/app/preload-detached.js', page: '/app/renderer/detached.html',
  mainWindow: () => main,
  onChange: payload => changes.push(payload),
  onHover: payload => hovers.push(payload),
  onDrop: async payload => { drops.push(payload); return dropAnswer; },
});

(async () => {
  const windows = make();
  const opened = windows.open('terminal:b', { title: 'zsh', point: { x: 1500, y: 300 }, size: { width: 700, height: 400 } });
  assert.equal(opened.ok, true);
  const win = windows.windowFor('terminal:b');
  assert.match(win.url, /detached\.html\?terminal=terminal%3Ab$/u, 'the page is told its terminal');
  assert.equal(win.options.webPreferences.preload, '/app/preload-detached.js', 'with the narrow bridge');
  assert.equal(win.options.webPreferences.sandbox, true);
  assert.equal(windows.owner(win.webContents), 'terminal:b');
  assert.equal(windows.owner(main.webContents), '', 'the main window is no terminal window');
  assert.deepEqual(changes.at(-1), { id: 'terminal:b', open: true });
  // Opening it again only brings it forward.
  assert.equal(windows.open('terminal:b').existing, true);

  // Output: only its own terminal's; the inventory to every window.
  windows.send('terminals:data', { id: 'terminal:a', data: 'x' });
  windows.send('terminals:data', { id: 'terminal:b', data: 'y' });
  windows.send('terminals:state', { sessions: [] });
  assert.deepEqual(win.sent.map(([channel, payload]) => [channel, payload.data || '']), [['terminals:data', 'y'], ['terminals:state', '']]);

  // The header drag moves the window; over the main window it shows where it would land.
  assert.equal(windows.dragStart('terminal:b', { x: 1700, y: 315 }), true);
  windows.dragMove('terminal:b', { x: 1800, y: 400 });
  assert.deepEqual([win.bounds.x, win.bounds.y], [1440, 370], 'the window keeps the grab point under the pointer');
  assert.equal(hovers.length, 0, 'away from the main window nothing is highlighted');
  windows.dragMove('terminal:b', { x: 600, y: 400 });
  assert.deepEqual(hovers.at(-1), { id: 'terminal:b', clientX: 600, clientY: 400 - 53, over: true });
  // Let go there: the workspace takes it, the window closes, nothing comes back.
  const docked = await windows.dragEnd('terminal:b', { x: 600, y: 400 });
  assert.deepEqual(docked, { docked: true });
  assert.deepEqual(drops.at(-1), { id: 'terminal:b', clientX: 600, clientY: 347 });
  assert.equal(win.destroyed, true);
  assert.equal(changes.some(item => item.open === false), false, 'a docked window does not also ask to put the terminal back');
  assert.deepEqual(windows.list(), [], 'and is not reopened at the next start');

  // A window let go where no panel takes it stays out.
  windows.open('terminal:c', { title: 'codex' });
  windows.dragStart('terminal:c', { x: 500, y: 300 });
  dropAnswer = false;
  assert.deepEqual(await windows.dragEnd('terminal:c', { x: 500, y: 300 }), { docked: false });
  assert.equal(windows.windowFor('terminal:c')?.isDestroyed(), false);

  // The person closes it: the terminal goes back, and it is forgotten.
  windows.open('terminal:d', { title: 'shell' });
  windows.windowFor('terminal:d').close();
  assert.deepEqual(changes.at(-1), { id: 'terminal:d', open: false, reason: 'closed' });
  assert.deepEqual(windows.list(), ['terminal:c']);

  // Quitting (or the main window closing) keeps the open ones for the next start.
  const before = changes.length;
  windows.windowFor('terminal:c').setBounds({ x: 1500, y: 120, width: 640, height: 420 });
  windows.closeAll();
  assert.equal(changes.length, before, 'closing with the app is not putting it back');
  const saved = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  assert.deepEqual(saved.windows.map(item => [item.id, item.bounds]), [['terminal:c', { x: 1500, y: 120, width: 640, height: 420 }]]);
  const again = make();
  assert.deepEqual(again.list(), ['terminal:c']);
  again.open('terminal:c', { title: 'codex' });
  assert.deepEqual(again.windowFor('terminal:c').bounds, { x: 1500, y: 120, width: 640, height: 420 }, 'it opens where it was');

  // Quitting closes the windows one by one, maybe before the main window: kept too.
  let quitting = false;
  const quitter = new DetachedTerminals({ BrowserWindow: FakeWindow, screen: { getAllDisplays: () => [primary], getPrimaryDisplay: () => primary }, storeFile, preload: 'p', page: '/app/renderer/detached.html', quitting: () => quitting, onChange: payload => changes.push(payload) });
  quitter.open('terminal:q', { title: 'q' });
  const beforeQuit = changes.length;
  quitting = true;
  quitter.windowFor('terminal:q').close();
  assert.equal(changes.length, beforeQuit, 'a window closed by quitting does not put its terminal back');
  assert.ok(new DetachedTerminals({ BrowserWindow: FakeWindow, screen: { getAllDisplays: () => [primary], getPrimaryDisplay: () => primary }, storeFile }).list().includes('terminal:q'));

  // A theme change recolors the windows that are already open.
  let shade = '#171717';
  const themed = new DetachedTerminals({ BrowserWindow: FakeWindow, screen: { getAllDisplays: () => [primary], getPrimaryDisplay: () => primary }, storeFile, preload: 'p', page: '/app/renderer/detached.html', background: () => shade });
  themed.open('terminal:theme', { title: 'theme' });
  assert.equal(themed.windowFor('terminal:theme').options.backgroundColor, '#171717');
  shade = '#f2f4f0';
  themed.syncAppearance();
  assert.equal(themed.windowFor('terminal:theme').backgroundColor, '#f2f4f0');
  themed.windowFor('terminal:theme').close();

  // Tearing a pane off: a hidden window with the pane's picture follows the
  // pointer outside the main window and takes no clicks; thrown away, the
  // terminal never left; let go, the same window becomes the terminal's own.
  const tearing = make();
  const beforeTear = changes.length;
  assert.equal(tearing.prepare('terminal:t', { title: 'tear', size: { width: 700, height: 400 }, snapshot: 'data:image/jpeg;base64,AA==', color: '#5a9' }), true);
  const torn = tearing.windowFor('terminal:t');
  assert.match(torn.url, /preview=1/);
  assert.equal(torn.ignoresMouse, true, 'the preview lets the pointer through');
  assert.equal(torn.options.show, false);
  torn.webContents.emit('did-start-loading'); torn.webContents.emit('did-finish-load');
  assert.deepEqual(torn.sent.find(([channel]) => channel === 'detached:preview')?.[1], { snapshot: 'data:image/jpeg;base64,AA==', title: 'tear', color: '#5a9' });
  torn.visible = false;
  assert.equal(tearing.tearMove('terminal:t', { x: 1300, y: 400 }), true);
  assert.deepEqual(torn.bounds, { x: 1140, y: 385, width: 700, height: 400 }, 'the header sits under the pointer');
  assert.equal(torn.shownInactive, true, 'shown without taking the focus from the main window');
  assert.equal(tearing.tearHide('terminal:t'), true);
  assert.equal(torn.visible, false);
  assert.equal(tearing.tearCancel('terminal:t'), true);
  assert.equal(torn.destroyed, true);
  assert.equal(changes.length, beforeTear, 'a thrown-away preview changes nothing');
  assert.equal(tearing.windowFor('terminal:t'), null);
  assert.ok(!tearing.list().includes('terminal:t'), 'nor is it remembered');
  tearing.prepare('terminal:t', { title: 'tear', size: { width: 700, height: 400 } });
  const kept = tearing.windowFor('terminal:t');
  kept.webContents.emit('did-finish-load');
  const result = tearing.open('terminal:t', { title: 'tear', point: { x: 1500, y: 300 } });
  assert.deepEqual(result, { ok: true, id: 'terminal:t' });
  assert.equal(tearing.windowFor('terminal:t'), kept, 'the same window is kept');
  assert.equal(kept.ignoresMouse, false);
  assert.equal(kept.focused, true);
  assert.ok(kept.sent.some(([channel]) => channel === 'detached:activate'), 'the page is told to show the terminal');
  assert.deepEqual(changes.at(-1), { id: 'terminal:t', open: true });
  assert.ok(tearing.list().includes('terminal:t'), 'a kept window is remembered');
  // A kept window is not a preview: the drag calls leave it alone.
  assert.equal(tearing.tearCancel('terminal:t'), false);
  assert.equal(tearing.prepare('terminal:t', {}), false);
  // Its chat state arrives once its page has loaded.
  assert.equal(tearing.sendState('terminal:t', { mode: 'chat' }), true);
  assert.deepEqual(kept.sent.at(-1), ['detached:state', { mode: 'chat' }]);
  tearing.close('terminal:t');

  // Main ends a window the workspace no longer wants (trash, gone terminal).
  assert.equal(again.close('terminal:c'), true);
  assert.deepEqual(again.list(), []);
  fs.rmSync(dir, { recursive: true, force: true });
  // Pinned above every other window, kept across a restart, unpinned on request.
  {
    const pinning = make();
    pinning.open('terminal:p', { title: 'pin', point: { x: 300, y: 300 }, size: { width: 600, height: 400 } });
    const pinWin = pinning.windowFor('terminal:p');
    assert.notEqual(pinWin.alwaysOnTop, true, 'a new window is not pinned');
    pinWin.webContents.emit('did-finish-load');
    assert.deepEqual(pinWin.sent.filter(([channel]) => channel === 'detached:pinned').at(-1), ['detached:pinned', false], 'the page learns it is not pinned');
    assert.equal(pinning.setPinned('terminal:p', true), true);
    assert.equal(pinWin.alwaysOnTop, true, 'pinned: above other windows');
    assert.deepEqual(pinWin.sent.at(-1), ['detached:pinned', true], 'the header shows it pinned');
    pinning.persist();
    assert.equal(JSON.parse(fs.readFileSync(storeFile, 'utf8')).windows.find(item => item.id === 'terminal:p').pinned, true, 'remembered with its place');
    const restarted = make();
    restarted.open('terminal:p');
    assert.equal(restarted.windowFor('terminal:p').alwaysOnTop, true, 'pinned again after a restart');
    assert.equal(restarted.setPinned('terminal:p', false), false);
    assert.equal(restarted.windowFor('terminal:p').alwaysOnTop, false, 'unpinned');
    restarted.persist();
    assert.equal(JSON.parse(fs.readFileSync(storeFile, 'utf8')).windows.find(item => item.id === 'terminal:p').pinned, false);
    assert.equal(restarted.setPinned('terminal:none', true), false, 'no window, nothing pinned');
    restarted.prepare('terminal:pv', { title: 'preview', size: { width: 500, height: 300 } });
    assert.equal(restarted.setPinned('terminal:pv', true), false, 'a window still being torn off cannot be pinned');
    restarted.tearCancel('terminal:pv');
    restarted.windowFor('terminal:p').close();
    pinWin.close();
  }
  console.log('PASS terminal windows: reopen on a monitor that is still there, own output only, header drag docks or stays, close puts back, quit keeps, tear-off preview kept or thrown away, pinned on top and kept');
})().catch(error => { console.error(error); process.exit(1); });
