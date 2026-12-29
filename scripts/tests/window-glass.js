'use strict';
// The windows of the looks (src/windowGlass.js, src/appearance.js): only the glass look on macOS asks
// for a window the desktop shows through. Everyone else gets the window and the file they always had.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MATERIAL, windowGlass, windowGlassOptions, syncWindowGlass } = require('../../src/windowGlass');
const { readAppearance, writeAppearance, windowColors } = require('../../src/appearance');
const { mainWindowChrome } = require('../../src/mainWindowChrome');
const { DetachedTerminals } = require('../../src/detachedTerminals');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-window-glass-')), file = path.join(folder, 'appearance.json');
const GLASS = { vibrancy: MATERIAL, visualEffectState: 'active', backgroundColor: '#00000000' };

function files() {
  const saved = value => { writeAppearance(file, value); return fs.readFileSync(file, 'utf8'); };
  const first = { theme: 'dark', look: 'classic', colors: 'default', system: false };
  assert.deepEqual(readAppearance(file), first, 'no file: dark, classic, own colours');
  for (const broken of ['', '{', 'null', '[]', '7', '{"theme":"blue","look":"neon","colors":"solarized","system":"yes"}', '{"colors":"constructor"}']) { fs.writeFileSync(file, broken); assert.deepEqual(readAppearance(file), first, broken); }
  // The file of an older version is read, and written the same for whoever keeps the app's own look.
  for (const theme of ['light', 'dark']) { fs.writeFileSync(file, JSON.stringify({ theme })); assert.deepEqual(readAppearance(file), { ...first, theme }); assert.equal(saved({ ...first, theme, system: true }), `{"theme":"${theme}"}`); }
  // So everyone who updates opens the window they closed, and a broken file the dark one.
  for (const [text, theme, background] of [['{"theme":"light"}', 'light', '#f6f3ed'], ['{"theme":"dark"}', 'dark', '#050506'], ['{"theme":"li', 'dark', '#050506']]) { fs.writeFileSync(file, text); const look = readAppearance(file); assert.deepEqual([look.theme, look.look, windowColors(look).own, windowColors(look).background, windowGlassOptions({ platform: 'darwin', look: look.look })], [theme, 'classic', true, background, {}], text); }
  for (const value of [{ theme: 'light', look: 'glass', colors: 'default', system: true }, { theme: 'dark', look: 'glass', colors: 'nord', system: false }, { theme: 'light', look: 'classic', colors: 'gruvbox', system: false }]) { saved(value); assert.deepEqual(readAppearance(file), value); }
}

function options() {
  for (const platform of ['darwin', 'win32', 'linux']) for (const look of ['classic', 'glass', undefined]) for (const reducedTransparency of [false, true]) {
    const state = { platform, look, reducedTransparency }, on = platform === 'darwin' && look === 'glass' && !reducedTransparency;
    assert.equal(windowGlass(state), on, JSON.stringify(state));
    assert.deepEqual(windowGlassOptions(state), on ? GLASS : {}, 'no option at all without glass');
  }
  // On: the blur is there before the hole. Off: the colour before the blur goes.
  const calls = [], window = { setVibrancy: value => calls.push(['vibrancy', value]), setBackgroundColor: value => calls.push(['background', value]) }, glass = { platform: 'darwin', look: 'glass' };
  syncWindowGlass(window, glass, '#101214'); syncWindowGlass(window, { ...glass, reducedTransparency: true }, '#131416'); syncWindowGlass(window, { ...glass, look: 'classic' }, '#050506');
  assert.deepEqual(calls, [['vibrancy', MATERIAL], ['background', '#00000000'], ['background', '#131416'], ['vibrancy', null], ['background', '#050506'], ['vibrancy', null]]);
}

function colors() {
  // The app's own, as they were before there was a choice.
  assert.deepEqual(['dark', 'light'].map(theme => { const { background, head, symbol } = windowColors({ theme, look: 'classic', colors: 'default' }); return [background, head, symbol]; }), [['#050506', '#171717', '#a1a1aa'], ['#f6f3ed', '#f2f4f0', '#5d6858']]);
  for (const theme of ['dark', 'light']) {
    const own = mainWindowChrome('win32', theme);
    assert.deepEqual(mainWindowChrome('win32', theme, windowColors({ theme, look: 'classic', colors: 'default' })), own, 'the strip of Windows too');
    for (const look of ['classic', 'glass']) for (const colors of ['default', 'nord']) {
      if (look === 'classic' && colors === 'default') continue;
      const given = windowColors({ theme, look, colors }), strip = mainWindowChrome('win32', theme, given).titleBarOverlay;
      assert.deepEqual(Object.keys(strip).sort(), Object.keys(own.titleBarOverlay).sort());
      assert.deepEqual([strip.color, strip.symbolColor, strip.height], [given.strip, given.symbol, own.titleBarOverlay.height]);
      for (const name of ['background', 'head', 'strip', 'symbol']) assert.match(given[name], /^#[0-9a-f]{6}$/u, `${theme}, ${look}, ${colors}: ${name}`);
      assert.deepEqual(mainWindowChrome('darwin', theme, given), mainWindowChrome('darwin', theme));
      assert.deepEqual(mainWindowChrome('linux', theme, given), {});
    }
  }
}

// Pulled-out windows: one made clear can be switched, one made solid stays solid.
class Window extends EventEmitter {
  constructor(options) { super(); this.options = options; this.calls = []; this.webContents = Object.assign(new EventEmitter(), { send() {}, setWindowOpenHandler() {}, isDestroyed: () => false, isLoadingMainFrame: () => false }); }
  loadURL() {} loadFile() {} isDestroyed() { return false; } isMaximized() { return false; } isMinimized() { return false; } isVisible() { return true; } isFullScreen() { return false; } setMenuBarVisibility() {} setTitleBarOverlay() {} show() {} focus() {}
  getBounds() { return { x: 0, y: 0, width: 760, height: 480 }; } getNormalBounds() { return this.getBounds(); }
  setBackgroundColor(value) { this.calls.push(['background', value]); } setVibrancy(value) { this.calls.push(['vibrancy', value]); }
}
function detached() {
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 }, workArea: { x: 0, y: 25, width: 1600, height: 975 } };
  let state = { platform: 'darwin', look: 'classic' };
  const make = extra => new DetachedTerminals({ BrowserWindow: Window, screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display }, storeFile: path.join(folder, 'windows.json'), preload: 'p', page: '/app/detached.html', background: () => '#171717', ...extra });
  const windows = make({ glass: () => state }), before = make({});
  before.open('terminal:x', {}); windows.open('terminal:a', {});
  const { webPreferences, ...plain } = before.windowFor('terminal:x').options, { webPreferences: _same, ...classic } = windows.windowFor('terminal:a').options;
  assert.deepEqual(classic, plain, 'the classic look opens the window it always did');
  assert(webPreferences.contextIsolation);
  state = { platform: 'darwin', look: 'glass' };
  windows.syncAppearance(); windows.open('terminal:b', {});
  const old = windows.windowFor('terminal:a'), clear = windows.windowFor('terminal:b');
  assert.deepEqual(old.calls, [['background', '#171717']], 'open before the choice: solid, its terminal goes on');
  for (const [name, value] of Object.entries(GLASS)) assert.equal(clear.options[name], value, name);
  assert.equal(clear.options.transparent, undefined);
  state = { ...state, reducedTransparency: true }; windows.syncAppearance();
  assert.deepEqual(clear.calls, [['background', '#171717'], ['vibrancy', null]]);
}

// At the exit, not before: a window saves its place a moment after it opens.
process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
files(); options(); colors(); detached();
