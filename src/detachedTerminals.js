'use strict';

const fs = require('fs');
const path = require('path');
const { windowGlass, windowGlassOptions, syncWindowGlass } = require('./windowGlass');

// A terminal pulled out of the main window into a window of its own. The PTY
// stays in the terminal host; the window is only another view of it. The main
// window keeps the terminal in its panel (hidden from its screen), so closing
// this window puts it back where it was.
//
// Main owns the windows and remembers where each one was, so a restart opens
// them again in the same place. The workspace decides which terminals are
// out: it asks main to open one, and main tells it when one closes or is
// dropped back on a panel.

const MIN_WIDTH = 360, MIN_HEIGHT = 220;
const DEFAULT_WIDTH = 760, DEFAULT_HEIGHT = 480;
const HEADER_HEIGHT = 30;

function finite(value) { return Number.isFinite(Number(value)) ? Math.round(Number(value)) : null; }

function cleanBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return null;
  const x = finite(bounds.x), y = finite(bounds.y), width = finite(bounds.width), height = finite(bounds.height);
  if (x === null || y === null || width === null || height === null) return null;
  return { x, y, width: Math.max(MIN_WIDTH, Math.min(8000, width)), height: Math.max(MIN_HEIGHT, Math.min(8000, height)) };
}

// Keep a remembered window reachable: a monitor that is gone (or moved) would
// otherwise open it where nobody can see or grab it. At least the header row
// and a good part of the width must lie on one display's work area.
function visibleBounds(bounds, displays, primary) {
  const wanted = cleanBounds(bounds);
  const areas = (displays || []).map(display => display.workArea).filter(Boolean);
  const fits = wanted && areas.some(area => {
    const left = Math.max(wanted.x, area.x), right = Math.min(wanted.x + wanted.width, area.x + area.width);
    const top = Math.max(wanted.y, area.y), bottom = Math.min(wanted.y + HEADER_HEIGHT, area.y + area.height);
    return right - left >= Math.min(120, wanted.width) && bottom - top >= HEADER_HEIGHT;
  });
  if (fits) return wanted;
  const area = primary?.workArea || areas[0] || { x: 0, y: 0, width: 1280, height: 800 };
  const width = Math.min(wanted?.width || DEFAULT_WIDTH, area.width), height = Math.min(wanted?.height || DEFAULT_HEIGHT, area.height);
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
}

// A new window opens with its header under the pointer, where the pane was let go.
function boundsAtPoint(point, size, displays, primary) {
  const width = cleanBounds({ x: 0, y: 0, ...size })?.width || DEFAULT_WIDTH;
  const height = cleanBounds({ x: 0, y: 0, ...size })?.height || DEFAULT_HEIGHT;
  const x = finite(point?.x), y = finite(point?.y);
  if (x === null || y === null) return visibleBounds(null, displays, primary);
  return visibleBounds({ x: x - Math.min(160, Math.round(width / 3)), y: y - Math.round(HEADER_HEIGHT / 2), width, height }, displays, primary);
}

class DetachedTerminals {
  constructor({ BrowserWindow, screen, storeFile, preload, page, icon, background = () => '#111111', symbolColor = () => '#a1a1aa', glass = () => null, mainWindow = () => null, onChange = () => {}, onHover = () => {}, onDrop = async () => false, quitting = () => false, log = () => {}, openLink = () => ({ action: 'deny' }) }) {
    Object.assign(this, { BrowserWindow, screen, storeFile, preload, page, icon, background, symbolColor, glass, mainWindow, onChange, onHover, onDrop, quitting, log, openLink });
    this.windows = new Map(); // terminal id -> { window, title, drag }
    this.saved = this.read();
    this.keepOnClose = false;
  }

  read() {
    try {
      const value = JSON.parse(fs.readFileSync(this.storeFile, 'utf8'));
      const list = Array.isArray(value?.windows) ? value.windows : [];
      return new Map(list.filter(item => typeof item?.id === 'string' && item.id).map(item => [item.id, { bounds: cleanBounds(item.bounds), maximized: item.maximized === true, pinned: item.pinned === true }]));
    } catch { return new Map(); }
  }

  persist() {
    const windows = [...this.saved].map(([id, value]) => ({ id, bounds: value.bounds, maximized: value.maximized, pinned: value.pinned === true }));
    try {
      fs.mkdirSync(path.dirname(this.storeFile), { recursive: true });
      const temporary = `${this.storeFile}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify({ version: 1, windows }, null, 2));
      fs.renameSync(temporary, this.storeFile);
    } catch (error) { this.log(error); }
  }

  // Terminals whose windows were open when the app last closed. The workspace
  // opens those that still exist and forgets the rest.
  list() { return [...this.saved.keys()]; }

  owner(contents) {
    if (!contents) return '';
    for (const [id, item] of this.windows) if (!item.window.isDestroyed() && item.window.webContents.id === contents.id) return id;
    return '';
  }

  windowFor(id) { const item = this.windows.get(String(id || '')); return item && !item.window.isDestroyed() ? item.window : null; }

  open(id, { title = '', point = null, size = null } = {}) {
    const key = String(id || '');
    if (!key) throw new Error('터미널을 찾을 수 없습니다.');
    const existing = this.windowFor(key);
    if (existing && this.windows.get(key).preview) return this.adopt(key, point);
    if (existing) {
      if (existing.isMinimized()) existing.restore();
      existing.show(); existing.focus();
      return { ok: true, id: key, existing: true };
    }
    const displays = this.screen.getAllDisplays(), primary = this.screen.getPrimaryDisplay();
    const remembered = this.saved.get(key);
    const bounds = point ? boundsAtPoint(point, size, displays, primary) : visibleBounds(remembered?.bounds, displays, primary);
    const item = this.create(key, bounds, { title });
    if (remembered?.maximized && !point) item.window.once('ready-to-show', () => item.window.maximize());
    if (remembered?.pinned) this.pin(item, true);
    item.window.once('ready-to-show', () => { if (!item.window.isDestroyed()) { item.window.show(); item.window.focus(); } });
    item.remember();
    this.onChange({ id: key, open: true });
    return { ok: true, id: key };
  }

  // Windows draws its caption buttons itself, over the page's header.
  captionColors() { return { color: this.background(), symbolColor: this.symbolColor(), height: HEADER_HEIGHT }; }

  // The theme changed: the page recolors itself, these two are the window's.
  syncAppearance() {
    for (const { window, takesGlass } of this.windows.values()) {
      if (window.isDestroyed()) continue;
      // Only a window made with glass can show the desktop, or stop to (src/windowGlass.js).
      if (takesGlass) syncWindowGlass(window, this.glass(), this.background());
      else window.setBackgroundColor(this.background());
      if (process.platform === 'win32') window.setTitleBarOverlay(this.captionColors());
    }
  }

  // The window itself. A preview is made while a pane is still being dragged
  // out of the main window: it shows a picture of the pane, follows the
  // pointer and takes no clicks; letting go keeps it (adopt), coming back in
  // throws it away. Its terminal is shown only once it is kept.
  create(key, bounds, { title = '', preview = false } = {}) {
    const glass = this.glass(), takesGlass = Boolean(glass) && windowGlass(glass);
    const window = new this.BrowserWindow({
      ...bounds,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      title: title || 'Terminal',
      icon: this.icon,
      backgroundColor: this.background(),
      show: false,
      // The header is the page's own, so a drag of it can be let go on a
      // panel of the main window. macOS keeps its window buttons inset in it;
      // Windows draws its caption buttons over its right end.
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 10, y: 9 } } : {}),
      ...(process.platform === 'win32' ? { titleBarOverlay: this.captionColors() } : {}),
      ...(takesGlass ? windowGlassOptions(glass) : {}),
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    const item = { window, takesGlass, title, drag: null, preview, size: { width: bounds.width, height: bounds.height }, snapshot: '', color: '', activated: false, pinned: false };
    this.windows.set(key, item);
    window.setMenuBarVisibility?.(false);
    window.webContents.setWindowOpenHandler(details => this.openLink(details));
    const url = new URL(require('url').pathToFileURL(this.page).href);
    url.searchParams.set('terminal', key);
    if (preview) url.searchParams.set('preview', '1');
    window.webContents.on('will-navigate', (event, next) => { if (next !== url.href) event.preventDefault(); });
    if (preview) window.setIgnoreMouseEvents?.(true);
    // isLoadingMainFrame() can still be true inside did-finish-load; the page
    // counts as loaded from that event on.
    window.webContents.on('did-start-loading', () => { item.loaded = false; });
    window.webContents.on('did-finish-load', () => { item.loaded = true; this.deliver(item); });
    window.loadURL(url.href);
    const remember = () => {
      if (window.isDestroyed() || item.preview) return;
      const maximized = window.isMaximized();
      const current = this.saved.get(key) || {};
      this.saved.set(key, { bounds: maximized ? current.bounds || window.getNormalBounds() : window.getBounds(), maximized, pinned: item.pinned === true });
      clearTimeout(item.persistTimer);
      item.persistTimer = setTimeout(() => this.persist(), 400);
    };
    item.remember = remember;
    for (const event of ['resize', 'move', 'maximize', 'unmaximize']) window.on(event, remember);
    window.on('closed', () => {
      clearTimeout(item.persistTimer);
      if (this.windows.get(key) === item) this.windows.delete(key);
      // A preview thrown away: the terminal never left its panel.
      if (item.preview) return;
      // Quitting (or the main window going away) keeps the window for the
      // next start; the person closing it puts the terminal back.
      if (this.keepOnClose || this.quitting()) { this.persist(); return; }
      if (item.docked) return;
      this.saved.delete(key);
      this.persist();
      this.onChange({ id: key, open: false, reason: 'closed' });
    });
    return item;
  }

  // The page learns its picture, and whether it is kept, once it has loaded.
  deliver(item) {
    const contents = item.window.isDestroyed() ? null : item.window.webContents;
    if (!contents || contents.isDestroyed() || !item.loaded) return;
    try {
      if (item.snapshot || item.color) contents.send('detached:preview', { snapshot: item.snapshot, title: item.title, color: item.color });
      if (item.activated) contents.send('detached:activate');
      contents.send('detached:pinned', item.pinned === true);
    } catch (error) { this.log(error); }
  }

  // Kept above every other window (other apps' too) until unpinned. The
  // choice is remembered with the window's place, so a restart keeps it.
  pin(item, value) {
    const pinned = value === true;
    item.pinned = pinned;
    if (!item.window.isDestroyed()) item.window.setAlwaysOnTop(pinned);
    return pinned;
  }

  setPinned(id, value) {
    const key = String(id || '');
    const item = this.windows.get(key);
    if (!item || item.window.isDestroyed() || item.preview) return false;
    const pinned = this.pin(item, value);
    item.remember();
    this.deliver(item);
    return pinned;
  }

  // Made as soon as a dragged pane nears the main window's edge, hidden, so
  // it can appear the moment the pointer leaves.
  prepare(id, { title = '', size = null, snapshot = '', color = '' } = {}) {
    const key = String(id || '');
    if (!key) return false;
    let item = this.windows.get(key);
    if (item && !item.window.isDestroyed() && !item.preview) return false;
    if (!item || item.window.isDestroyed()) {
      const width = cleanBounds({ x: 0, y: 0, ...size })?.width || DEFAULT_WIDTH;
      const height = cleanBounds({ x: 0, y: 0, ...size })?.height || DEFAULT_HEIGHT;
      item = this.create(key, { x: -20000, y: -20000, width, height }, { title, preview: true });
    }
    Object.assign(item, { title: title || item.title, snapshot: snapshot || item.snapshot, color: color || item.color });
    this.deliver(item);
    return true;
  }

  // The pointer is outside the main window: the preview sits under it.
  tearMove(id, point) {
    const item = this.windows.get(String(id || ''));
    const x = finite(point?.x), y = finite(point?.y);
    if (!item?.preview || item.window.isDestroyed() || x === null || y === null) return false;
    const { width, height } = item.size;
    item.window.setBounds({ x: x - Math.min(160, Math.round(width / 3)), y: y - Math.round(HEADER_HEIGHT / 2), width, height });
    if (!item.window.isVisible()) item.window.showInactive();
    return true;
  }

  // Back over the main window: the preview hides until the pointer leaves again.
  tearHide(id) {
    const item = this.windows.get(String(id || ''));
    if (!item?.preview || item.window.isDestroyed()) return false;
    item.window.hide();
    return true;
  }

  tearCancel(id) {
    const item = this.windows.get(String(id || ''));
    if (!item?.preview || item.window.isDestroyed()) return false;
    item.window.destroy();
    return true;
  }

  // Let go outside the main window: the preview becomes the terminal's window.
  adopt(key, point) {
    const item = this.windows.get(key);
    const { window } = item;
    item.preview = false; item.activated = true;
    window.setIgnoreMouseEvents?.(false);
    const x = finite(point?.x), y = finite(point?.y);
    if (x !== null && y !== null) {
      const displays = this.screen.getAllDisplays(), primary = this.screen.getPrimaryDisplay();
      window.setBounds(boundsAtPoint(point, item.size, displays, primary));
    }
    window.show(); window.focus();
    this.deliver(item);
    item.remember();
    this.onChange({ id: key, open: true });
    return { ok: true, id: key };
  }

  // The workspace's view of the terminal (its AI, chat jobs, chosen view).
  sendState(id, state) {
    const item = this.windows.get(String(id || ''));
    const contents = item && !item.window.isDestroyed() ? item.window.webContents : null;
    if (!contents || contents.isDestroyed() || !item.loaded) return false;
    try { contents.send('detached:state', state); return true; } catch (error) { this.log(error); return false; }
  }

  // The workspace took the terminal back (dropped on a panel, closed, trashed).
  close(id, { docked = false } = {}) {
    const key = String(id || '');
    const item = this.windows.get(key);
    this.saved.delete(key);
    this.persist();
    if (!item || item.window.isDestroyed()) return false;
    item.docked = true;
    item.window.close();
    if (!docked) this.onChange({ id: key, open: false, reason: 'removed' });
    return true;
  }

  setTitle(id, title) {
    const window = this.windowFor(id);
    if (!window) return false;
    const text = String(title || '').slice(0, 200);
    window.setTitle(text || 'Terminal');
    window.webContents.send('detached:title', text);
    return true;
  }

  // The header drag runs in the page: it reports the pointer and main moves
  // the window, so the drop point is known exactly (macOS reports no end of
  // a native title-bar drag).
  dragStart(id, point) {
    const item = this.windows.get(String(id || ''));
    const x = finite(point?.x), y = finite(point?.y);
    if (!item || item.window.isDestroyed() || x === null || y === null) return false;
    if (item.window.isMaximized()) {
      // Dragging a maximized window first restores it under the pointer.
      const normal = item.window.getNormalBounds();
      const max = item.window.getBounds();
      item.window.unmaximize();
      const ratio = max.width ? (x - max.x) / max.width : 0.5;
      const offsetX = Math.round(normal.width * ratio);
      item.window.setBounds({ ...normal, x: x - offsetX, y: y - Math.round(HEADER_HEIGHT / 2) });
    }
    const bounds = item.window.getBounds();
    item.drag = { dx: x - bounds.x, dy: y - bounds.y, width: bounds.width, height: bounds.height, over: false };
    return true;
  }

  dragMove(id, point) {
    const item = this.windows.get(String(id || ''));
    const x = finite(point?.x), y = finite(point?.y);
    if (!item?.drag || item.window.isDestroyed() || x === null || y === null) return false;
    item.window.setBounds({ x: x - item.drag.dx, y: y - item.drag.dy, width: item.drag.width, height: item.drag.height });
    const over = this.overMain({ x, y });
    if (over || item.drag.over) this.onHover({ id: String(id), ...(over || {}), over: Boolean(over) });
    item.drag.over = Boolean(over);
    return true;
  }

  async dragEnd(id, point, cancelled = false) {
    const key = String(id || '');
    const item = this.windows.get(key);
    if (!item?.drag) return { docked: false };
    const wasOver = item.drag.over;
    item.drag = null;
    const over = !cancelled && this.overMain(point);
    if (wasOver || over) this.onHover({ id: key, over: false });
    if (!over) return { docked: false };
    let docked = false;
    try { docked = await this.onDrop({ id: key, ...over }); } catch (error) { this.log(error); }
    if (docked) this.close(key, { docked: true });
    return { docked: Boolean(docked) };
  }

  // The point in the main window's page, when the pointer is over it.
  overMain(point) {
    const main = this.mainWindow();
    const x = finite(point?.x), y = finite(point?.y);
    if (!main || main.isDestroyed() || !main.isVisible() || main.isMinimized() || x === null || y === null) return null;
    const content = main.getContentBounds();
    if (x < content.x || y < content.y || x >= content.x + content.width || y >= content.y + content.height) return null;
    return { clientX: x - content.x, clientY: y - content.y };
  }

  toggleMaximize(id) {
    const window = this.windowFor(id);
    if (!window) return false;
    if (window.isMaximized()) window.unmaximize(); else window.maximize();
    return true;
  }

  // Terminal output for one terminal goes to its own window only; the
  // inventory and connection news go to every window.
  send(channel, payload) {
    for (const [id, item] of this.windows) {
      if (item.window.isDestroyed()) continue;
      if (channel === 'terminals:data' && payload?.id !== id) continue;
      if (channel === 'terminals:viewers' && payload?.id !== id) continue;
      const contents = item.window.webContents;
      if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) continue;
      try { contents.send(channel, payload); } catch (error) { this.log(error); }
    }
  }

  // The main window went away or the app quits: close every window but keep
  // it remembered, so the next start opens it again.
  closeAll() {
    this.keepOnClose = true;
    for (const item of this.windows.values()) if (!item.window.isDestroyed()) item.window.close();
  }

  // A new main window starts empty again; windows close normally from now on.
  resume() { this.keepOnClose = false; }
}

module.exports = { DetachedTerminals, visibleBounds, boundsAtPoint, cleanBounds };
