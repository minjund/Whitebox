'use strict';

// Ghostty's VT parser/state runs locally in WASM; node-pty still owns the shell.
// Keep the pinned ghostty-web API differences here, away from session delivery.
(() => {
  let initialization;
  let ghostty;
  let ghosttyWeb;
  let nextGridId = 0;
  function ready() {
    if (!initialization) {
      initialization = import('../node_modules/@crunchloop/ghostty-web/dist/ghostty-web.es.js')
        .then(async module => {
          ghosttyWeb = module;
          ghostty = await module.Ghostty.load();
        }).catch(error => {
          initialization = null;
          throw error;
        });
    }
    return initialization;
  }

  // Moving the window to another display (Retina 2x <-> external 1x) changes
  // devicePixelRatio. Chromium does not always report it: once the window has
  // been resized, the resolution media query and window resize events can stay
  // silent while the ratio changes, and a canvas drawn for the old ratio is
  // stretched and blurry until the pane happens to resize. One shared watcher
  // takes every hint it gets and also compares the ratio twice a second.
  const pixelRatioWatch = {
    terminals: new Set(),
    timer: 0,
    query: null,
    check() {
      for (const terminal of [...pixelRatioWatch.terminals]) terminal.applyPixelRatio();
    },
    arm() {
      pixelRatioWatch.query?.removeEventListener('change', pixelRatioWatch.onQuery);
      pixelRatioWatch.query = typeof window.matchMedia === 'function'
        ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null;
      pixelRatioWatch.query?.addEventListener('change', pixelRatioWatch.onQuery);
    },
    onQuery() { pixelRatioWatch.check(); pixelRatioWatch.arm(); },
    onHint() { pixelRatioWatch.check(); },
    add(terminal) {
      pixelRatioWatch.terminals.add(terminal);
      if (pixelRatioWatch.timer) return;
      pixelRatioWatch.arm();
      window.addEventListener('resize', pixelRatioWatch.onHint);
      window.addEventListener('focus', pixelRatioWatch.onHint);
      document.addEventListener('visibilitychange', pixelRatioWatch.onHint);
      pixelRatioWatch.timer = setInterval(() => {
        // Re-arm when the ratio moved without an event so the next change reports again.
        if (pixelRatioWatch.query && !pixelRatioWatch.query.matches) pixelRatioWatch.arm();
        pixelRatioWatch.check();
      }, 500);
    },
    delete(terminal) {
      pixelRatioWatch.terminals.delete(terminal);
      if (pixelRatioWatch.terminals.size || !pixelRatioWatch.timer) return;
      clearInterval(pixelRatioWatch.timer);
      pixelRatioWatch.timer = 0;
      pixelRatioWatch.query?.removeEventListener('change', pixelRatioWatch.onQuery);
      pixelRatioWatch.query = null;
      window.removeEventListener('resize', pixelRatioWatch.onHint);
      window.removeEventListener('focus', pixelRatioWatch.onHint);
      document.removeEventListener('visibilitychange', pixelRatioWatch.onHint);
    },
  };

  const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack',
    'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
  const COLOR_QUERY = /\x1b\](\d+);([^\x07\x1b]*)(\x07|\x1b\\)|\x1b\[\?996n/g;
  function parseColor(value) {
    const text = String(value || '').trim();
    let match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
    if (match) {
      const hex = match[1].length === 3 ? match[1].replace(/./g, c => c + c) : match[1];
      return [0, 2, 4].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16));
    }
    match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(text);
    return match ? match.slice(1, 4).map(Number) : [0, 0, 0];
  }
  function xtermRgb(rgb) {
    return `rgb:${rgb.map(value => (Math.max(0, Math.min(255, value)) * 257).toString(16).padStart(4, '0')).join('/')}`;
  }
  function paletteColor(theme, index) {
    if (index < 16) return theme[ANSI_NAMES[index]];
    if (index < 232) {
      const levels = [0, 95, 135, 175, 215, 255], value = index - 16;
      return `rgb(${levels[Math.floor(value / 36)]}, ${levels[Math.floor(value / 6) % 6]}, ${levels[value % 6]})`;
    }
    const gray = 8 + (index - 232) * 10;
    return `rgb(${gray}, ${gray}, ${gray})`;
  }
  // Some TUIs (Codex) ask for the background once, at startup, and keep painting
  // surfaces for that theme after Whitebox switched. These helpers move such a
  // surface to the current theme and keep the text on it readable.
  const BLOCK_ELEMENT = code => (code >= 0x2580 && code <= 0x259f) || (code >= 0x1fb00 && code <= 0x1fbff);
  function luminance(rgb) {
    const [r, g, b] = rgb.map(value => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const lightness = rgb => (Math.max(...rgb) + Math.min(...rgb)) / 510;
  // Same hue and HSL saturation at another lightness.
  function withLightness(rgb, target) {
    const from = lightness(rgb), room = value => 1 - Math.abs(2 * value - 1);
    const scale = room(from) ? room(target) / room(from) : 0;
    return rgb.map(value => Math.round(Math.max(0, Math.min(255, (target + (value / 255 - from) * scale) * 255))));
  }
  const LIGHT_SURFACE = 0.8;
  function adaptColors(fg, bg, bgIsDefault, scheme) {
    let surface = bg;
    if (!bgIsDefault) {
      const level = lightness(bg);
      if (scheme === 'light' && level < 0.3) surface = withLightness(bg, 1 - level * 0.4);
      if (scheme === 'dark' && level > LIGHT_SURFACE) surface = withLightness(bg, Math.min(0.3, (1 - level) / 0.4 + 0.04));
    }
    let text = fg;
    if (contrast(text, surface) < 4.5) {
      const end = luminance(surface) > 0.18 ? 0 : 1;
      const start = lightness(fg);
      for (let step = 1; step <= 10 && contrast(text, surface) < 4.5; step += 1) text = withLightness(fg, start + (end - start) * step / 10);
    }
    return { fg: text, bg: surface };
  }
  const tellsColorScheme = reply => reply.includes('\x1b]11;') || reply.startsWith('\x1b[?997;');
  // Returns { end, reply } per answerable query, where end is the offset in
  // this chunk just after the query. A query split across PTY chunks is
  // completed from a short carried tail of the previous chunk.
  function colorQueries(terminal, data) {
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) return [];
    const carry = terminal.colorQueryCarry || '';
    if (!carry && !data.includes(typeof data === 'string' ? '\x1b' : 0x1b)) return [];
    // One character per byte keeps match offsets equal to byte offsets.
    const chunk = typeof data === 'string' ? data : new TextDecoder('latin1').decode(data);
    const text = carry + chunk;
    let tail = text.lastIndexOf('\x1b');
    // A chunk can end between an OSC body and the ESC of its ST terminator.
    if (tail > 0 && tail === text.length - 1) {
      const previous = text.lastIndexOf('\x1b', tail - 1);
      if (previous >= 0 && text[previous + 1] === ']' && !text.slice(previous, tail).includes('\x07')) tail = previous;
    }
    const pending = tail >= 0 && text.length - tail <= 256 && /^\x1b(?:$|\[(?:\?(?:9(?:9(?:6)?)?)?)?$|\](?:[^\x07\x1b]*)(?:\x1b)?$)/.test(text.slice(tail));
    terminal.colorQueryCarry = pending ? text.slice(tail) : '';
    const replies = [];
    COLOR_QUERY.lastIndex = 0;
    for (let match; (match = COLOR_QUERY.exec(text));) {
      const end = COLOR_QUERY.lastIndex - carry.length;
      if (end <= 0) continue;
      if (!match[1]) { replies.push({ end, reply: `\x1b[?997;${terminal.colorScheme() === 'dark' ? 1 : 2}n` }); continue; }
      const code = Number(match[1]), fields = match[2].split(';'), terminator = match[3];
      let reply = '';
      if (code === 4) {
        for (let i = 0; i + 1 < fields.length; i += 2) {
          const index = Number(fields[i]);
          if (fields[i + 1] === '?' && Number.isInteger(index) && index >= 0 && index <= 255) {
            reply += `\x1b]4;${index};${terminal.colorReport(4, index)}${terminator}`;
          }
        }
      } else if (code >= 10 && code <= 12) {
        // xterm lets one OSC 10 query 10, 11 and 12 in order: OSC 10;?;? .
        fields.forEach((field, offset) => {
          if (field === '?' && code + offset <= 12) reply += `\x1b]${code + offset};${terminal.colorReport(code + offset)}${terminator}`;
        });
      }
      if (reply) replies.push({ end, reply });
    }
    return replies;
  }

  class Terminal {
    constructor(options = {}) {
      this.backend = new ghosttyWeb.Terminal({ ...options, ghostty, focusOnOpen: false,
        preserveScrollOnWrite: true, emitTerminalResponses: !options.disableStdin });
      this.disposed = false;
      this.callbacks = new Set();
      this.renderListeners = new Set();
      this.scrollListeners = new Set();
      this.addons = [];
      this.writing = false;
      this.contentVersion = 0;
      this.textSnapshot = null;
      const buffers = new Map();
      const buffer = type => {
        if (!buffers.has(type)) {
          buffers.set(type, new Proxy(this.backend.buffer[type], {
            get: (target, key) => {
              if (key === 'baseY') return type === 'normal' ? this.backend.getScrollbackLength() : 0;
              if (key === 'viewportY') return type === 'normal'
                ? Math.max(0, this.backend.getScrollbackLength() - Math.round(this.backend.getViewportY())) : 0;
              if (key === 'getLine') return row => this.getBufferLine(target, type, row);
              const value = target[key];
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }));
        }
        return buffers.get(type);
      };
      const owner = this;
      this.buffer = {
        get active() { return buffer(owner.backend.wasmTerm?.isAlternateScreen() ? 'alternate' : 'normal'); },
        get normal() { return buffer('normal'); },
        get alternate() { return buffer('alternate'); },
      };
      // Preserve view options used by the preedit overlay. The Canvas renderer
      // owns its font metrics; unsupported xterm typography is not assumed.
      Object.assign(this.backend.options, { fontWeight: 'normal', fontWeightBold: 'bold', letterSpacing: 0,
        screenReaderMode: options.screenReaderMode !== false });
      this.options = new Proxy(this.backend.options, {
        set: (target, key, value) => {
          target[key] = value;
          // Pinned setColors() keeps the cells it already read, so printed ANSI
          // colors would stay in the old palette until the next output.
          if (key === 'theme' && this.wasmTerm) this.wasmTerm.viewportValid = false;
          if (key === 'theme') { this.adaptedColors.clear(); this.reportColorSchemeChange(); }
          if (['fontSize', 'fontFamily', 'theme'].includes(key)) this.refresh();
          return true;
        },
      });
      this.reportedColorScheme = this.colorScheme();
      this.reportedBackground = this.backgroundColor();
      // The theme the running app was last told about. Unknown ('') for an app
      // that never asks (a plain shell), and after a replay.
      this.answeredColorScheme = '';
      this.replayedColorQuery = false;
      this.adaptedColors = new Map();
      this.colorQueryCarry = '';
      this.backend.onScroll(() => {
        if (!this.writing) this.emitScroll();
      });
      this.backend.onRender(() => this.emitRender());
    }

    get cols() { return this.backend.cols; }
    get rows() { return this.backend.rows; }
    get element() { return this.backend.element; }
    get textarea() { return this.backend.textarea; }
    get renderer() { return this.backend.renderer; }
    get wasmTerm() { return this.backend.wasmTerm; }
    getBufferLine(buffer, type, row) {
      const line = buffer.getLine(row);
      if (!line) return undefined;
      const base = type === 'normal' ? this.backend.getScrollbackLength() : 0;
      // The pinned buffer line already owns a copy of these cells. Avoid a
      // second WASM extraction and per-cell Proxy allocation for plain text.
      const cells = line.cells || (row < base ? this.wasmTerm.getScrollbackLine(row) : this.wasmTerm.getLine(row - base));
      const chars = column => {
        const cell = cells?.[column];
        if (!cell || cell.width === 0) return '';
        if (cell.grapheme_len > 0) return row < base
          ? this.wasmTerm.getScrollbackGraphemeString(row, column)
          : this.wasmTerm.getGraphemeString(row - base, column);
        return cell.codepoint ? String.fromCodePoint(cell.codepoint) : '';
      };
      const getCell = column => {
        const original = line.getCell(column);
        if (!original) return undefined;
        return new Proxy(original, { get: (target, key) => {
          if (key === 'getChars') return () => chars(column);
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        } });
      };
      return {
        length: line.length, isWrapped: line.isWrapped, getCell,
        translateToString(trimRight = false, start = 0, end = line.length) {
          let text = '';
          let limit = Math.min(end, line.length);
          if (trimRight) while (limit > start && !cells?.[limit - 1]?.codepoint) limit -= 1;
          for (let col = Math.max(0, start); col < limit; col += 1) {
            if ((cells?.[col]?.width ?? 1) > 0) text += chars(col) || ' ';
          }
          return text;
        },
      };
    }
    readTextSnapshot(readinessText) {
      if (this.textSnapshot?.version === this.contentVersion && this.textSnapshot.reader === readinessText) return this.textSnapshot.value;
      const buffer = this.buffer.active, start = Math.max(0, buffer.length - 400);
      const rows = new Map();
      const getLine = row => {
        if (!rows.has(row)) rows.set(row, buffer.getLine(row));
        return rows.get(row);
      };
      const lines = [];
      for (let row = start; row < buffer.length; row++) lines.push(getLine(row)?.translateToString(true) || '');
      const cachedBuffer = new Proxy(buffer, { get: (target, key) => key === 'getLine' ? getLine : target[key] });
      const value = { text: lines.join('\n').slice(-24000), readinessText: readinessText?.(cachedBuffer) || '' };
      // Cache strings only; do not retain hundreds of WASM cell arrays per pane.
      this.textSnapshot = { version: this.contentVersion, reader: readinessText, value };
      return value;
    }
    onData(listener) { return this.backend.onData(listener); }
    onResize(listener) { return this.backend.onResize(listener); }
    onSelectionChange(listener) { return this.backend.onSelectionChange(listener); }
    onCursorMove(listener) { return this.onRender(listener); }
    onScroll(listener) { this.scrollListeners.add(listener); return { dispose: () => this.scrollListeners.delete(listener) }; }
    onRender(listener) { this.renderListeners.add(listener); return { dispose: () => this.renderListeners.delete(listener) }; }

    open(host) {
      const element = document.createElement('div');
      // Retain existing layout selectors while replacing the actual emulator.
      element.className = 'xterm ghostty-terminal';
      element.dataset.terminalEngine = 'ghostty';
      host.appendChild(element);
      // Whitebox grants focus only for an explicit user gesture.
      this.backend.focus = () => this.focus();
      this.opening = true;
      try { this.backend.open(element); } finally { this.opening = false; }
      this.adaptStaleSurfaces();
      this.leaveBackgroundClear();
      this.watchPixelRatio();
      // Ghostty's mouse protocol sends one step per wheel event. Trackpads emit
      // many subpixel events, so normalize distance once for every buffer mode.
      let remainder = 0, lastAt = 0, lastMode = '';
      this.backend.attachCustomWheelEventHandler(event => {
        if (event.ctrlKey || event.metaKey || !Number.isFinite(event.deltaY)) return true;
        const tracking = !this.options.disableStdin && this.wasmTerm.hasMouseTracking() && !event.shiftKey
          && !this.scrollbarElement?.contains(event.target);
        const alternate = this.wasmTerm.isAlternateScreen();
        const mode = `${tracking}:${alternate}:${event.deltaMode}`;
        const now = performance.now();
        if (mode !== lastMode || now - lastAt > 250 || Math.sign(remainder) !== Math.sign(event.deltaY)) remainder = 0;
        lastAt = now; lastMode = mode;
        const height = Math.max(1, this.renderer.getMetrics().height);
        remainder += event.deltaMode === 1 ? event.deltaY
          : event.deltaMode === 2 ? event.deltaY * this.rows : event.deltaY / height;
        const lines = Math.trunc(remainder);
        remainder -= lines;
        if (tracking) {
          for (let step = 0; step < Math.abs(lines); step++) {
            this.backend.inputHandler.handleWheelEvent(new WheelEvent('wheel', {
              deltaY: Math.sign(lines), deltaMode: 1, clientX: event.clientX, clientY: event.clientY,
              shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
            }));
          }
        } else if (alternate && !this.options.disableStdin) {
          for (let step = 0; step < Math.abs(lines); step++) this.backend.input(lines < 0 ? '\x1b[A' : '\x1b[B', true);
        } else if (lines) this.scrollLines(lines);
        return true;
      });
      // Native mouse/clipboard handlers must use the same lossless cell reader.
      this.backend.selectionManager.getSelection = () => this.getSelection();
      this.installScrollbar();
      element.removeAttribute('contenteditable');
      element.removeAttribute('tabindex');
      element.setAttribute('role', 'group');
      this.renderer.getCanvas().classList.add('xterm-screen', 'ghostty-screen');
      this.textarea.classList.add('xterm-helper-textarea', 'ghostty-input');
      this.textarea.readOnly = this.options.disableStdin;
      this.textarea.addEventListener('keydown', event => {
        // Ghostty returns before its custom handler for Process/229 keys.
        // Native Korean IMEs can label Cmd/Ctrl+V that way while marked text
        // is active. Give clipboard shortcuts to the app before IME routing.
        const key = String(event.key || '').toLowerCase();
        const command = (event.ctrlKey || event.metaKey) && !event.altKey;
        const clipboard = command && (['KeyC', 'KeyV'].includes(event.code) || ['c', 'v'].includes(key))
          || event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && (event.code === 'Insert' || event.key === 'Insert');
        if (clipboard && this.customKeyHandler?.(event) === false) {
          event.preventDefault(); event.stopImmediatePropagation();
        }
      }, true);
      this.textarea.addEventListener('paste', event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const text = event.clipboardData?.getData('text/plain');
        if (text) this.paste(text);
      }, true);
      // Canvas has no readable text for assistive technology. Maintain only
      // visible rows in a throttled, visually hidden accessibility surface.
      if (this.options.screenReaderMode !== false) {
        this.accessibility = document.createElement('div');
        this.accessibility.className = 'ghostty-accessibility xterm-rows';
        this.accessibility.setAttribute('role', 'log');
        this.accessibility.setAttribute('aria-label', 'Terminal output');
        this.accessibility.setAttribute('aria-live', 'off');
        element.appendChild(this.accessibility);
      }
      this.textarea.addEventListener('focus', () => {
        if (this.wasmTerm.hasFocusEvents()) this.input('\x1b[I', true);
      });
      this.textarea.addEventListener('blur', () => {
        if (this.wasmTerm.hasFocusEvents()) this.input('\x1b[O', true);
      });
      this.refresh();
    }

    installScrollbar() {
      // Pinned 0.4.6 clears the last 14 canvas pixels when painting its
      // scrollbar, including when there is no scrollback. FitAddon already
      // reserves a gutter outside the grid; paint and hit-test there instead.
      if (typeof this.renderer.renderScrollbar !== 'function'
        || typeof this.backend.handleMouseDown !== 'function') throw new Error('Ghostty scrollbar API changed');
      this.renderer.renderScrollbar = () => {};
      this.element.removeEventListener('mousedown', this.backend.handleMouseDown, true);
      const rail = document.createElement('div');
      rail.className = 'ghostty-scrollbar';
      rail.setAttribute('role', 'scrollbar');
      rail.setAttribute('aria-label', 'Terminal scrollback');
      rail.setAttribute('aria-orientation', 'vertical');
      const screen = this.renderer.getCanvas();
      if (!screen.id) screen.id = `whitebox-terminal-grid-${++nextGridId}`;
      rail.setAttribute('aria-controls', screen.id);
      rail.setAttribute('aria-valuemin', '0');
      rail.tabIndex = 0;
      const thumb = document.createElement('div');
      thumb.className = 'ghostty-scrollbar-thumb';
      rail.appendChild(thumb);
      this.element.appendChild(rail);
      this.scrollbarElement = rail;
      let geometry = null;
      let drag = null;
      let lastGeometry = '';
      const sync = () => {
        const buffer = this.buffer.active;
        const maximum = buffer.type === 'normal' ? buffer.baseY : 0;
        const metrics = this.renderer.getMetrics();
        const canvas = this.renderer.getCanvas();
        const height = this.rows * metrics.height;
        const track = Math.max(0, height - 8);
        const thumbHeight = Math.min(track, Math.max(20, track * this.rows / (maximum + this.rows)));
        geometry = { maximum, range: Math.max(0, track - thumbHeight), offset: buffer.viewportY };
        const signature = `${maximum}:${buffer.viewportY}:${this.cols}:${this.rows}:${metrics.width}:${metrics.height}:${canvas.offsetLeft}:${canvas.offsetTop}`;
        if (signature === lastGeometry) return;
        lastGeometry = signature;
        rail.hidden = maximum <= 0;
        Object.assign(rail.style, { left: `${canvas.offsetLeft + this.cols * metrics.width}px`, top: `${canvas.offsetTop}px`, height: `${height}px` });
        Object.assign(thumb.style, { top: `${4 + (maximum ? buffer.viewportY / maximum * geometry.range : 0)}px`, height: `${thumbHeight}px` });
        rail.setAttribute('aria-valuemax', String(maximum));
        rail.setAttribute('aria-valuenow', String(buffer.viewportY));
      };
      rail.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !geometry?.maximum) return;
        event.preventDefault(); event.stopPropagation();
        if (event.target !== thumb) {
          const fraction = (event.clientY - rail.getBoundingClientRect().top - 4) / Math.max(1, this.rows * this.renderer.getMetrics().height - 8);
          this.scrollToLine(Math.round(Math.max(0, Math.min(1, fraction)) * geometry.maximum));
        }
        drag = { y: event.clientY, offset: this.buffer.active.viewportY };
        rail.setPointerCapture(event.pointerId);
      });
      rail.addEventListener('pointermove', event => {
        if (!drag || !rail.hasPointerCapture(event.pointerId) || !geometry?.range) return;
        this.scrollToLine(Math.max(0, Math.min(geometry.maximum,
          Math.round(drag.offset + (event.clientY - drag.y) / geometry.range * geometry.maximum))));
      });
      const finish = () => { drag = null; };
      rail.addEventListener('pointerup', finish);
      rail.addEventListener('pointercancel', finish);
      rail.addEventListener('lostpointercapture', finish);
      rail.addEventListener('keydown', event => {
        // This UI control never owns input for the terminal program. Leave
        // unhandled browser defaults (for example Tab) free to move focus.
        event.stopPropagation();
        const movements = { ArrowUp: -1, ArrowDown: 1, PageUp: -this.rows, PageDown: this.rows };
        if (!(event.key in movements) && !['Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        this.scrollToLine(event.key === 'Home' ? 0 : event.key === 'End' ? geometry.maximum
          : Math.max(0, Math.min(geometry.maximum, this.buffer.active.viewportY + movements[event.key])));
      });
      this.onRender(sync);
      this.onScroll(sync);
      sync();
    }

    focus() {
      if (!this.opening && !this.disposed) this.textarea?.focus({ preventScroll: true });
    }
    blur() { this.textarea?.blur(); }
    loadAddon(addon) { addon.activate(this); this.addons.push(addon); }
    attachCustomKeyEventHandler(handler) {
      this.customKeyHandler = handler;
      this.backend.attachCustomKeyEventHandler(event => {
        if (handler(event) === false) return true;
        // 0.4 encodes Shift+Tab as Tab. Preserve the TUI backtab key.
        if (event.key === 'Tab' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
          this.input('\x1b[Z', true);
          return true;
        }
        return false;
      });
    }
    input(data, wasUserInput = true) { if (!this.disposed) this.backend.input(data, wasUserInput); }
    paste(data) {
      // Match terminal paste semantics, including protection against a pasted
      // escape sequence ending the application's bracketed-paste envelope.
      let text = String(data).replace(/\r\n|\n/g, '\r');
      if (this.wasmTerm.hasBracketedPaste()) text = text.replace(/\x1b/g, '');
      if (!text) return;
      this.preparePaste?.();
      this.backend.paste(text);
    }
    write(data, callback) {
      if (this.disposed) { if (callback) queueMicrotask(callback); return; }
      const active = this.buffer.active;
      const anchor = active.viewportY;
      const following = anchor >= active.baseY;
      if (data.length) this.contentVersion += 1;
      this.writing = true;
      try {
        // The pinned WASM allocator does not accept a zero-byte allocation.
        if (data.length) this.writeAnsweringColorQueries(data);
        if (!following && this.buffer.active.type === 'normal') this.scrollToLine(anchor);
      } finally { this.writing = false; }
      this.emitScroll();
      // backend.write already schedules a dirty-row paint. A forced full
      // refresh here repaints every row for every small PTY echo/fragment.
      // ghostty-web ties write callbacks to RAF, which stalls hidden sessions.
      // Parsing is synchronous; a task yields between replay chunks everywhere.
      if (callback) {
        const timer = setTimeout(() => {
          this.callbacks.delete(timer);
          callback();
        }, 0);
        this.callbacks.add(timer);
      }
    }
    // The pinned WASM answers DA/DSR but not color queries. TUIs such as
    // Claude Code's "auto" theme ask OSC 11 for the background and fall back
    // to an inherited COLORFGBG (often another terminal's light profile) when
    // nothing answers. Answer with the colors this canvas actually paints.
    // Each reply is sent right after its query is parsed, before any later
    // DA1 in the same chunk, because apps use DA1 as "no more answers".
    writeAnsweringColorQueries(data) {
      const answering = !this.options.disableStdin && this.backend.options.emitTerminalResponses && !this.suppressResponses;
      let queries = colorQueries(this, data);
      if (!answering) {
        // A replayed query is not answered again, but shows that the app asks.
        if (!this.replayedColorQuery && queries.some(({ reply }) => tellsColorScheme(reply))) this.replayedColorQuery = true;
        queries = [];
      }
      let start = 0;
      for (const { end, reply } of queries) {
        if (end > start) this.backend.write(data.slice(start, end));
        start = Math.max(start, end);
        this.backend.dataEmitter.fire(reply);
        if (tellsColorScheme(reply)) this.appKnowsColorScheme();
      }
      if (start < data.length) this.backend.write(start ? data.slice(start) : data);
    }
    colorReport(code, index) {
      const theme = this.backend.renderer?.theme || this.backend.currentTheme || {};
      const value = code === 10 ? theme.foreground : code === 11 ? theme.background
        : code === 12 ? theme.cursor || theme.foreground : paletteColor(theme, index);
      return xtermRgb(parseColor(value));
    }
    colorScheme() {
      const theme = this.backend.renderer?.theme || this.backend.currentTheme || {};
      const [r, g, b] = parseColor(theme.background);
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5 ? 'light' : 'dark';
    }
    backgroundColor() { return String((this.backend.renderer?.theme || this.backend.currentTheme || {}).background || ''); }
    reportColorSchemeChange() {
      const scheme = this.colorScheme(), background = this.backgroundColor();
      if (scheme === this.reportedColorScheme && background === this.reportedBackground) return;
      this.reportedColorScheme = scheme;
      this.reportedBackground = background; // another colour theme: the app asks for its colours again
      if (this.options.disableStdin || this.suppressResponses || !this.wasmTerm?.getMode(2031, false)) return;
      this.backend.dataEmitter.fire(`\x1b[?997;${scheme === 'dark' ? 1 : 2}n`);
      this.answeredColorScheme = scheme;
      this.onAppColorScheme?.(scheme);
    }
    appKnowsColorScheme() {
      const scheme = this.colorScheme();
      if (this.answeredColorScheme === scheme) return;
      this.answeredColorScheme = scheme;
      this.onAppColorScheme?.(scheme);
      this.refresh();
    }
    // An app that knows the current theme, or never asked for one, is painted
    // exactly as it wrote. For one that was told the other theme, cells are
    // repainted for the current one. After a replay that holds a color query
    // the app may have been told either: the light theme repaints as if it was
    // told dark, the dark theme moves only surfaces painted for the light one.
    // Only the drawing changes.
    adaptStaleSurfaces() {
      const renderer = this.renderer;
      if (typeof renderer?.renderCellBackground !== 'function' || typeof renderer.renderCellText !== 'function') {
        return; // Without these hooks the terminal still works, unadapted.
      }
      const drawBackground = renderer.renderCellBackground, drawText = renderer.renderCellText;
      renderer.renderCellBackground = (cell, ...rest) => drawBackground.call(renderer, this.adaptCell(cell), ...rest);
      renderer.renderCellText = (cell, ...rest) => drawText.call(renderer, this.adaptCell(cell), ...rest);
    }
    adaptCell(cell) {
      const scheme = this.reportedColorScheme, told = this.answeredColorScheme;
      if (told ? told === scheme : !this.replayedColorQuery) return cell;
      if (cell.fgIsDefault && cell.bgIsDefault) return cell;
      if (!told && scheme === 'dark' && (cell.bgIsDefault || lightness([cell.bg_r, cell.bg_g, cell.bg_b]) <= LIGHT_SURFACE)) return cell;
      // Inverse cells already use theme colors; block elements are pictures.
      if ((cell.flags & ghosttyWeb.CellFlags.INVERSE) || BLOCK_ELEMENT(cell.codepoint)) return cell;
      const key = `${cell.fgIsDefault ? '' : `${cell.fg_r},${cell.fg_g},${cell.fg_b}`}/${cell.bgIsDefault ? '' : `${cell.bg_r},${cell.bg_g},${cell.bg_b}`}`;
      let colors = this.adaptedColors.get(key);
      if (!colors) {
        const theme = this.renderer.theme;
        const { fg, bg } = adaptColors(cell.fgIsDefault ? parseColor(theme.foreground) : [cell.fg_r, cell.fg_g, cell.fg_b],
          cell.bgIsDefault ? parseColor(theme.background) : [cell.bg_r, cell.bg_g, cell.bg_b], cell.bgIsDefault, scheme);
        colors = { fg_r: fg[0], fg_g: fg[1], fg_b: fg[2], fgIsDefault: false, bg_r: bg[0], bg_g: bg[1], bg_b: bg[2] };
        if (this.adaptedColors.size > 4096) this.adaptedColors.clear();
        this.adaptedColors.set(key, colors);
      }
      return { ...cell, ...colors };
    }
    writeln(data, callback) { this.write(`${data}\r\n`, callback); }
    resize(cols, rows) {
      this.contentVersion += 1;
      this.syncPixelRatio();
      this.backend.resize(cols, rows);
      // 0.4 overwrites the DPR-scaled canvas after renderer.resize(). Restore it.
      this.renderer.resize(this.cols, this.rows);
      this.refresh();
      this.emitScroll();
      this.alignToDevicePixels();
    }
    // A canvas placed at a fractional device-pixel offset is resampled by the
    // compositor and every glyph turns blurry. Small panes hit this often: the
    // wrapped pane header and split percentages give the grid subpixel origins.
    // Shift the canvas by under one device pixel so its bitmap maps 1:1.
    // The renderer reads devicePixelRatio once when it is created. Zooming the
    // window (Cmd -/+) or moving it to another display changes the ratio, and a
    // bitmap drawn for the old ratio is stretched and blurry. Redraw for the
    // current ratio; metrics are rounded to device pixels, so remeasure too.
    syncPixelRatio() {
      const renderer = this.renderer, ratio = window.devicePixelRatio || 1;
      if (this.disposed || !renderer || renderer.devicePixelRatio === ratio) return false;
      renderer.devicePixelRatio = ratio;
      renderer.remeasureFont?.();
      renderer.resize(this.cols, this.rows);
      return true;
    }
    watchPixelRatio() {
      this.roundCanvasToDevicePixels();
      pixelRatioWatch.add(this);
    }
    // Called by the shared watcher; cheap when the ratio is unchanged.
    applyPixelRatio() {
      if (this.disposed || !this.syncPixelRatio()) return;
      this.refresh();
      // Cells were remeasured for the new ratio, so the grid may fit
      // a different number of columns in the same pane.
      for (const addon of this.addons) if (addon instanceof FitAddon) addon.fit();
      this.alignToDevicePixels();
    }
    // Pinned 0.4.6 sets canvas.width = cssWidth * ratio, which truncates.
    // With a fractional ratio (Windows 125/150 %, zoom) cssWidth * ratio is
    // 1923.9999..., the bitmap loses a device pixel and is stretched to fit.
    roundCanvasToDevicePixels() {
      const renderer = this.renderer;
      if (!renderer || renderer.whiteboxRounded) return;
      if (typeof renderer.resize !== 'function' || !renderer.canvas || !renderer.ctx || !renderer.metrics) {
        throw new Error('Ghostty renderer sizing API changed');
      }
      renderer.whiteboxRounded = true;
      // Same steps as the pinned renderer's resize(), with the bitmap rounded.
      renderer.resize = function roundedResize(cols, rows) {
        const ratio = this.devicePixelRatio || 1, canvas = this.canvas, ctx = this.ctx;
        const cssWidth = cols * this.metrics.width, cssHeight = rows * this.metrics.height;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        canvas.width = Math.round(cssWidth * ratio);
        canvas.height = Math.round(cssHeight * ratio);
        ctx.scale(ratio, ratio);
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillStyle = this.theme.background;
        if (this.theme.clearBackground) ctx.clearRect(0, 0, cssWidth, cssHeight);
        else ctx.fillRect(0, 0, cssWidth, cssHeight);
      };
    }
    // The same steps as the pinned renderer's renderLine(), but a theme with clearBackground
    // leaves the row clear where the pinned one fills it with the background.
    leaveBackgroundClear() {
      const renderer = this.renderer;
      if (typeof renderer?.renderLine !== 'function' || typeof renderer.renderCellBackground !== 'function' || typeof renderer.renderCellText !== 'function') return;
      const drawLine = renderer.renderLine;
      renderer.renderLine = function clearLine(cells, row, cols, graphemeRow = row) {
        if (!this.theme.clearBackground) return drawLine.call(this, cells, row, cols, graphemeRow);
        this.ctx.clearRect(0, row * this.metrics.height, cols * this.metrics.width, this.metrics.height);
        for (let at = 0; at < cells.length; at += 1) if (cells[at].width !== 0) this.renderCellBackground(cells[at], at, row);
        for (let at = 0; at < cells.length; at += 1) if (cells[at].width !== 0) this.renderCellText(cells[at], at, row, undefined, graphemeRow);
        return undefined;
      };
    }
    alignToDevicePixels() {
      const canvas = this.renderer?.getCanvas?.();
      if (this.disposed || !canvas?.isConnected) return;
      if (this.syncPixelRatio()) this.refresh();
      const ratio = window.devicePixelRatio || 1;
      const previous = this.pixelShift || { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const snap = value => {
        const offset = (Math.round(value * ratio) - value * ratio) / ratio;
        return Math.abs(offset) < 0.001 ? 0 : Math.round(offset * 1000) / 1000;
      };
      const shift = { x: snap(rect.left - previous.x), y: snap(rect.top - previous.y) };
      if (shift.x === previous.x && shift.y === previous.y) return;
      this.pixelShift = shift;
      canvas.style.transform = shift.x || shift.y ? `translate(${shift.x}px, ${shift.y}px)` : '';
    }
    refresh() {
      if (!this.renderer || this.disposed) return;
      if (this.wasmTerm.getMode(2026)) return;
      this.renderer.render(this.wasmTerm, true, this.backend.getViewportY(), this.backend);
      this.emitRender();
    }
    emitRender() {
      if (this.disposed) return;
      this.scheduleAccessibleRows();
      for (const listener of this.renderListeners) listener({ start: 0, end: this.rows - 1 });
    }
    scheduleAccessibleRows() {
      if (!this.accessibility || this.accessibilityTimer) return;
      this.accessibilityTimer = setTimeout(() => {
        this.accessibilityTimer = null;
        if (this.disposed) return;
        const buffer = this.buffer.active;
        const live = document.activeElement === this.textarea ? 'polite' : 'off';
        if (this.accessibility.getAttribute('aria-live') !== live) this.accessibility.setAttribute('aria-live', live);
        const key = `${this.contentVersion}:${buffer.viewportY}:${this.rows}`;
        if (key === this.accessibilityVersion) return;
        this.accessibilityVersion = key;
        while (this.accessibility.children.length > this.rows) this.accessibility.lastChild.remove();
        for (let row = 0; row < this.rows; row += 1) {
          let element = this.accessibility.children[row];
          if (!element) { element = document.createElement('div'); this.accessibility.appendChild(element); }
          const text = buffer.getLine(buffer.viewportY + row)?.translateToString(true) || '';
          if (element.textContent !== text) element.textContent = text;
        }
      }, 80);
    }
    emitScroll() {
      this.scheduleAccessibleRows();
      for (const listener of this.scrollListeners) listener(this.buffer.active.viewportY);
    }
    scrollLines(amount) { this.backend.scrollLines(amount); this.refresh(); }
    scrollPages(amount) { this.scrollLines(amount * this.rows); }
    scrollToTop() { this.backend.scrollToTop(); this.refresh(); }
    scrollToBottom() { this.backend.scrollToBottom(); this.refresh(); }
    scrollToLine(line) {
      // The upstream method accepts distance *from the bottom*, unlike xterm.
      this.backend.scrollToLine(Math.max(0, this.buffer.active.baseY - line));
      this.refresh();
    }
    clear() { this.write('\x1b[2J\x1b[H'); }
    reset() {
      // Keep the same WASM object: upstream reset replaces it while selection
      // retains a freed reference. RIS + ED3 reset state and erase scrollback.
      this.clearSelection();
      this.contentVersion += 1;
      this.answeredColorScheme = '';
      this.replayedColorQuery = false;
      this.backend.write('\x1bc\x1b[3J');
      this.scrollToBottom();
    }
    getSelection() {
      const manager = this.backend.selectionManager;
      if (!manager?.selectionStart || !manager.selectionEnd) return '';
      let start = manager.selectionStart;
      let end = manager.selectionEnd;
      if (start.absoluteRow > end.absoluteRow
        || (start.absoluteRow === end.absoluteRow && start.col > end.col)) [start, end] = [end, start];
      const buffer = this.buffer.active;
      const lines = [];
      for (let row = Math.max(0, start.absoluteRow); row <= Math.min(end.absoluteRow, buffer.length - 1); row += 1) {
        const line = buffer.getLine(row);
        if (!line) continue;
        // Trim unused cells, retaining explicitly printed spaces and graphemes.
        lines.push(line.translateToString(true, row === start.absoluteRow ? start.col : 0,
          row === end.absoluteRow ? end.col + 1 : line.length));
      }
      return lines.join('\n');
    }
    hasSelection() { return this.backend.hasSelection(); }
    clearSelection() { this.backend.clearSelection(); }
    setSelection(start, end) {
      // Pinned 0.4.6 selects only the viewport even for selectAll(). Its public
      // API cannot express a scrollback range. Keep this narrow compatibility
      // hook here and exercise full-history copy with the real bundled engine.
      const manager = this.backend.selectionManager;
      if (!manager || !('selectionStart' in manager) || !('selectionEnd' in manager)) {
        throw new Error('Ghostty selection API changed; update the terminal adapter');
      }
      this.backend.selectAll();
      manager.selectionStart = start;
      manager.selectionEnd = end;
      this.refresh();
    }
    selectAll() { this.setSelection({ col: 0, absoluteRow: 0 }, { col: this.cols - 1, absoluteRow: this.buffer.active.length - 1 }); }
    select(column, row, length) {
      if (length <= 0) return this.clearSelection();
      const start = Math.max(0, row) * this.cols + Math.max(0, column);
      const end = Math.min(this.buffer.active.length * this.cols - 1, start + length - 1);
      this.setSelection({ col: start % this.cols, absoluteRow: Math.floor(start / this.cols) },
        { col: end % this.cols, absoluteRow: Math.floor(end / this.cols) });
    }
    selectLines(start, end) { this.select(0, Math.min(start, end), (Math.abs(end - start) + 1) * this.cols); }
    measureTextCells(text) {
      if (!this.measurement) this.measurement = ghostty.createTerminal(1024, 2, { scrollbackLimit: 0 });
      this.measurement.write(`\x1bc${String(text).slice(0, 1024)}`);
      const cursor = this.measurement.getCursor();
      return cursor.y * 1024 + cursor.x;
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      pixelRatioWatch.delete(this);
      this.textSnapshot = null;
      for (const addon of this.addons) addon.dispose();
      this.addons = [];
      // Let already accepted writes finish their promises, even on disposal.
      this.renderListeners.clear();
      this.scrollListeners.clear();
      clearTimeout(this.accessibilityTimer);
      this.measurement?.free();
      const element = this.element;
      this.backend.dispose();
      element?.remove();
    }
  }

  class FitAddon {
    constructor() { this.measurement = new ghosttyWeb.FitAddon(); }
    activate(terminal) { this.terminal = terminal; this.measurement.activate(terminal); }
    proposeDimensions() {
      const size = this.measurement.proposeDimensions();
      return size && { cols: Math.max(2, Math.min(500, size.cols)), rows: Math.max(1, Math.min(200, size.rows)) };
    }
    fit() {
      const terminal = this.terminal;
      if (!terminal || terminal.disposed) return;
      const size = this.proposeDimensions();
      // The native addon drops fits during its 50ms cooldown and remembers a
      // stale last size across replay hydration. Compare the live grid so the
      // last drag/window size always reaches both the canvas and the PTY.
      if (size && (size.cols !== terminal.cols || size.rows !== terminal.rows)) terminal.resize(size.cols, size.rows);
      // The grid can keep its size while the pane origin moves by a subpixel.
      else terminal.alignToDevicePixels?.();
    }
    observeResize() {
      if (!this.terminal?.element || this.observer) return;
      this.observer = new ResizeObserver(() => this.fit());
      this.observer.observe(this.terminal.element);
    }
    dispose() { this.observer?.disconnect(); this.measurement.dispose(); this.terminal = null; }
  }
  const TERMINAL_THEMES = Object.freeze({
    dark: Object.freeze({
      background: '#030304',
      foreground: '#f0f0f2',
      cursor: '#f4f4f5',
      cursorAccent: '#09090b',
      selectionBackground: '#3a3a40',
      black: '#111113',
      red: '#ff7b91',
      green: '#4dd2a2',
      yellow: '#f1b95f',
      blue: '#76b7f3',
      magenta: '#c69af4',
      cyan: '#73c7d4',
      white: '#d6d6da',
      brightBlack: '#7f7f89',
      brightRed: '#ffa0ae',
      brightGreen: '#7be0b8',
      brightYellow: '#f5d18a',
      brightBlue: '#9bcbfa',
      brightMagenta: '#dcb6fa',
      brightCyan: '#98dee5',
      brightWhite: '#ffffff',
    }),
    light: Object.freeze({
      background: '#f3f0ea',
      foreground: '#26221f',
      cursor: '#6254d9',
      cursorAccent: '#ffffff',
      selectionBackground: '#ddd6fa',
      black: '#24211f',
      red: '#bc2f4a',
      green: '#0b7658',
      yellow: '#9a5a00',
      blue: '#25669c',
      magenta: '#7a4fa2',
      cyan: '#24788c',
      white: '#68616f',
      brightBlack: '#6f6861',
      brightRed: '#a42e49',
      brightGreen: '#075f47',
      brightYellow: '#794409',
      brightBlue: '#254f82',
      brightMagenta: '#643b8a',
      brightCyan: '#1a6576',
      brightWhite: '#24211f',
    }),
  });

  const WORKSPACE_SURFACES = Object.freeze({
    dark: Object.freeze({ background: '#0c0c0c', foreground: '#d0d0d0', cursor: '#ddd', cursorAccent: '#0c0c0c', selectionBackground: '#383838' }),
    light: Object.freeze({ background: '#ffffff', foreground: '#242923', cursor: '#242923', cursorAccent: '#ffffff', selectionBackground: '#cfe0d3' }),
  });

  function workspaceTheme() {
    const name = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    // The workspace paints its panes in its own neutral surface (the pane
    // backgrounds in styles-workspace-clean.css and styles-detached.css).
    const page = document.documentElement.dataset, workspace = page.workspace === 'terminal';
    const surface = workspace ? window.WhiteboxColorThemes?.terminal(page.colors, name) || WORKSPACE_SURFACES[name] : null;
    // On glass the pane behind the canvas has the background, a little clear (--lg-screen in
    // glass.css). The colours stay whole: apps ask for them and inverse text is drawn with them.
    // Ghostty lays a new theme over the last one, so what only some themes have is always named:
    // its own colour of selected text, which is what the app's own colours have, and a full background.
    return { selectionForeground: '#1e1e1e', ...TERMINAL_THEMES[name], ...surface, clearBackground: workspace && page.look === 'glass' };
  }

  function workspaceOptions(fontSize = 15) {
    return { fontSize, fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, "D2Coding", monospace',
      cursorBlink: true, cursorStyle: 'bar', screenReaderMode: true, letterSpacing: 0,
      lineHeight: fontSize >= 17 ? 1.32 : 1.28, scrollback: 5_000, theme: workspaceTheme() };
  }
  function createView(host, options = {}) {
    const engine = window.WhiteboxTerminalEngine;
    const terminal = new engine.Terminal(options);
    const fit = new engine.FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    if (!options.disableStdin) terminal.loadAddon(window.WhiteboxTerminalIme.createAddon());
    if (!options.disableStdin) host.addEventListener('pointerdown', event => focusFromPointer(event, terminal));
    return { terminal, fit };
  }
  function focusFromPointer(event, terminal) {
    if (event.button !== 0) return;
    // Blank panel space otherwise runs Chromium's default focus change after
    // focus(), immediately blurring the native IME textarea again. Preserve
    // canvas mouse events for selection and terminal mouse reporting.
    if (!terminal.element.contains(event.target)) event.preventDefault();
    terminal.focus();
  }
  window.WhiteboxTerminalEngine = { ready, Terminal, FitAddon, createView, focusFromPointer, workspaceOptions, workspaceTheme, name: 'ghostty', get initialized() { return Boolean(ghostty); } };
})();
