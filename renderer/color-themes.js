'use strict';

// The colour themes: every colour of one, light and dark, for the app and its terminals.
// One entry of THEMES is one theme; everything else in this file works on any entry, so a
// new theme is a new entry (and its words in Settings are its own name).
//
// The colours are the published ones of each project, unchanged. All licences allow it:
//   Catppuccin   MIT         https://github.com/catppuccin/palette, terminal: https://github.com/catppuccin/ghostty
//   Tokyo Night  Apache-2.0  https://github.com/folke/tokyonight.nvim (extras/ghostty, extras/lua)
//   Gruvbox      MIT/X11     https://github.com/morhetz/gruvbox (colors/gruvbox.vim)
//   Rosé Pine    MIT         https://github.com/rose-pine/palette, terminal: https://github.com/rose-pine/ghostty
//   Nord         MIT         https://github.com/nordtheme/nord. It has no light terminal of its own: that is
//                            "Nord Light" of https://github.com/mbadolato/iTerm2-Color-Schemes (MIT)
//
// side: beside the work (sidebar, bars). bg: the work and the terminal. raised: cards, menus,
// dialogs. wash: a row under the pointer. chosen: the chosen row. ansi: the 16 colours in order.
((root, make) => {
  const themes = make();
  if (typeof module === 'object' && module.exports) module.exports = themes; else { root.WhiteboxColorThemes = themes; themes.install(root.document); }
})(typeof window === 'undefined' ? globalThis : window, () => {
  const THEMES = Object.freeze({
    catppuccin: { name: 'Catppuccin',
      dark: { bg: '#1e1e2e', side: '#181825', raised: '#313244', wash: '#313244', chosen: '#45475a', line: '#45475a', text: '#cdd6f4', muted: '#bac2de', faint: '#a6adc8', accent: '#cba6f7', good: '#a6e3a1', warn: '#f9e2af', danger: '#f38ba8',
        cursor: '#f5e0dc', cursorText: '#11111b', selection: '#353749', selectionText: '#cdd6f4',
        ansi: '#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8 #585b70 #f37799 #89d88b #ebd391 #74a8fc #f2aede #6bd7ca #bac2de' },
      light: { bg: '#eff1f5', side: '#e6e9ef', raised: '#eff1f5', wash: '#dce0e8', chosen: '#ccd0da', line: '#bcc0cc', text: '#4c4f69', muted: '#5c5f77', faint: '#6c6f85', accent: '#8839ef', good: '#40a02b', warn: '#df8e1d', danger: '#d20f39',
        cursor: '#dc8a78', cursorText: '#eff1f5', selection: '#d8dae1', selectionText: '#4c4f69',
        ansi: '#5c5f77 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #acb0be #6c6f85 #de293e #49af3d #eea02d #456eff #fe85d8 #2d9fa8 #bcc0cc' } },
    'tokyo-night': { name: 'Tokyo Night',
      dark: { bg: '#1a1b26', side: '#16161e', raised: '#292e42', wash: '#292e42', chosen: '#3b4261', line: '#3b4261', text: '#c0caf5', muted: '#a9b1d6', faint: '#737aa2', accent: '#7aa2f7', good: '#9ece6a', warn: '#e0af68', danger: '#f7768e',
        cursor: '#c0caf5', cursorText: '#1a1b26', selection: '#283457', selectionText: '#c0caf5',
        ansi: '#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #ff899d #9fe044 #faba4a #8db0ff #c7a9ff #a4daff #c0caf5' },
      light: { bg: '#e1e2e7', side: '#d0d5e3', raised: '#e1e2e7', wash: '#c4c8da', chosen: '#b7c1e3', line: '#a8aecb', text: '#3760bf', muted: '#6172b0', faint: '#68709a', accent: '#2e7de9', good: '#587539', warn: '#8c6c3e', danger: '#f52a65',
        cursor: '#3760bf', cursorText: '#e1e2e7', selection: '#b7c1e3', selectionText: '#3760bf',
        ansi: '#b4b5b9 #f52a65 #587539 #8c6c3e #2e7de9 #9854f1 #007197 #6172b0 #a1a6c5 #ff4774 #5c8524 #a27629 #358aff #a463ff #007ea8 #3760bf' } },
    gruvbox: { name: 'Gruvbox',
      dark: { bg: '#282828', side: '#1d2021', raised: '#3c3836', wash: '#3c3836', chosen: '#504945', line: '#504945', text: '#ebdbb2', muted: '#d5c4a1', faint: '#a89984', accent: '#fabd2f', good: '#b8bb26', warn: '#fe8019', danger: '#fb4934',
        cursor: '#ebdbb2', cursorText: '#282828', selection: '#665c54', selectionText: '#ebdbb2',
        ansi: '#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2' },
      light: { bg: '#fbf1c7', side: '#f2e5bc', raised: '#fbf1c7', wash: '#ebdbb2', chosen: '#d5c4a1', line: '#d5c4a1', text: '#3c3836', muted: '#504945', faint: '#7c6f64', accent: '#076678', good: '#79740e', warn: '#af3a03', danger: '#9d0006',
        cursor: '#3c3836', cursorText: '#fbf1c7', selection: '#d5c4a1', selectionText: '#3c3836',
        ansi: '#fbf1c7 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #7c6f64 #928374 #9d0006 #79740e #b57614 #076678 #8f3f71 #427b58 #3c3836' } },
    'rose-pine': { name: 'Rosé Pine',
      dark: { bg: '#191724', side: '#1f1d2e', raised: '#26233a', wash: '#26233a', chosen: '#403d52', line: '#403d52', text: '#e0def4', muted: '#908caa', faint: '#6e6a86', accent: '#c4a7e7', good: '#9ccfd8', warn: '#f6c177', danger: '#eb6f92',
        cursor: '#e0def4', cursorText: '#191724', selection: '#403d52', selectionText: '#e0def4',
        ansi: '#26233a #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4 #6e6a86 #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4' },
      light: { bg: '#faf4ed', side: '#f2e9e1', raised: '#fffaf3', wash: '#f2e9e1', chosen: '#dfdad9', line: '#dfdad9', text: '#464261', muted: '#797593', faint: '#9893a5', accent: '#907aa9', good: '#286983', warn: '#ea9d34', danger: '#b4637a',
        cursor: '#464261', cursorText: '#faf4ed', selection: '#dfdad9', selectionText: '#464261',
        ansi: '#f2e9e1 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #464261 #9893a5 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #464261' } },
    nord: { name: 'Nord',
      dark: { bg: '#2e3440', side: '#2e3440', raised: '#3b4252', wash: '#3b4252', chosen: '#434c5e', line: '#4c566a', text: '#eceff4', muted: '#e5e9f0', faint: '#d8dee9', accent: '#88c0d0', good: '#a3be8c', warn: '#ebcb8b', danger: '#bf616a',
        cursor: '#d8dee9', cursorText: '#2e3440', selection: '#434c5e', selectionText: '#d8dee9', terminalText: '#d8dee9',
        ansi: '#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4' },
      light: { bg: '#e5e9f0', side: '#d8dee9', raised: '#eceff4', wash: '#d8dee9', chosen: '#c9d1df', line: '#c0c8d6', text: '#2e3440', muted: '#3b4252', faint: '#4c566a', accent: '#5e81ac', good: '#96b17f', warn: '#c5a565', danger: '#bf616a',
        cursor: '#7bb3c3', cursorText: '#3b4252', selection: '#d8dee9', selectionText: '#4c556a', terminalText: '#414858',
        ansi: '#3b4252 #bf616a #96b17f #c5a565 #81a1c1 #b48ead #7bb3c3 #a5abb6 #4c566a #bf616a #96b17f #c5a565 #81a1c1 #b48ead #82afae #eceff4' } },
  });
  const DEFAULT = 'default', IDS = Object.freeze([DEFAULT, ...Object.keys(THEMES)]);
  // What 기본 looks like, for its card in Settings only: nothing of the app is painted from here.
  const DEFAULT_CARD = { dark: { bg: '#0c0c0c', side: '#080808', line: '#292929', text: '#e5e5e5', dots: ['#c8c8c8', '#89c9ae', '#e3b05b', '#ef7d70'] }, light: { bg: '#ffffff', side: '#fafbf9', line: '#e3e8df', text: '#242923', dots: ['#537b60', '#387a60', '#b7791f', '#c2483b'] } };

  const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const hex = color => '#' + color.map(value => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('');
  // `over` laid on `under` with that much of it.
  const lay = (over, under, amount) => over.map((value, at) => value * amount + under[at] * (1 - amount));
  const light = color => { const [r, g, b] = color.map(value => (value / 255 <= .04045 ? value / 255 / 12.92 : ((value / 255 + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
  const ENOUGH = 4.6, GLASS = 4.75; // 4.5:1, and a little for rounding and for the gradients of glass

  // The published colour where it can be read on every one of these surfaces, or else that colour
  // moved toward white (dark) or black (light) just as far as it takes.
  function readable(color, surfaces, mode, enough = ENOUGH) {
    const end = mode === 'dark' ? WHITE : BLACK;
    for (let step = 0; step <= 50; step += 1) { const moved = rgb(hex(lay(end, color, step / 50))); if (surfaces.every(surface => contrast(moved, surface) >= enough)) return moved; }
    return end;
  }

  // ---- Glass (glass.css): what can lie behind its words ----
  // What macOS makes of a black and of a white desktop (measured on the window material of
  // src/windowGlass.js). The page's own tint comes on it: --lg-page, --lg-chrome.
  const MATERIAL = { dark: [[33, 33, 33], [126, 126, 126]], light: [[147, 147, 147], [236, 236, 236]] };
  // The fills of glass.css: a sheet's own (--lg-chrome), and the chosen row's on top (--lg-select).
  const SHEET = { dark: [WHITE, .08], light: [WHITE, .3] }, CHOSEN = { dark: [WHITE, .13], light: [BLACK, .09] };
  // The darkest and the brightest the lens lets through (TONE in glass-lens.js), with the fill of --lg-float.
  const LENS = { dark: [[40, 40, 40], [91, 91, 91]], light: [[172, 172, 172], [255, 255, 255]] };
  // What a word can lie on when `clear` of the desktop comes through a sheet: plain glass, and a chosen row.
  function glassSurfaces(bg, mode, clear) {
    const tints = MATERIAL[mode].map(desktop => lay(desktop, bg, clear)), sheets = [...tints, ...tints.map(tint => lay(SHEET[mode][0], tint, SHEET[mode][1]))];
    const row = under => lay(CHOSEN[mode][0], under, CHOSEN[mode][1]);
    return { sheets: [...sheets, ...sheets.map(row)], plain: [...sheets, ...LENS[mode]], chosen: [...sheets, ...LENS[mode]].map(row) };
  }
  // The most of the desktop a sheet with words on it may let through: as much as leaves the theme's
  // own text readable, on a chosen row too, when it is moved most of the way to white or black.
  function glassRoom(bg, text, mode) {
    const words = lay(mode === 'dark' ? WHITE : BLACK, text, mode === 'dark' ? .85 : .5);
    for (let clear = 90; clear > 10; clear -= 1) { if (glassSurfaces(bg, mode, clear / 100).sheets.every(surface => contrast(words, surface) >= GLASS)) return clear / 100; }
    return .1;
  }

  // The same for the terminal, whose text keeps its published colour: at most a quarter.
  function terminalRoom(bg, text, mode) {
    for (let clear = 25; clear > 0; clear -= 1) { if (MATERIAL[mode].every(desktop => contrast(text, lay(desktop, bg, clear / 100)) >= ENOUGH)) return clear / 100; }
    return 0;
  }

  // One theme's colours -> the names the style sheets use. The same for every theme.
  function tokens(id, mode) {
    const from = THEMES[id]?.[mode];
    if (!from) return null;
    const color = Object.fromEntries(['bg', 'side', 'raised', 'wash', 'chosen', 'line', 'text', 'muted', 'faint', 'accent', 'good', 'warn', 'danger'].map(name => [name, rgb(from[name])]));
    const surfaces = [color.bg, color.side, color.raised, color.wash, color.chosen], room = glassRoom(color.bg, color.text, mode), glass = glassSurfaces(color.bg, mode, room);
    const out = { bg: color.bg, side: color.side, raised: color.raised, wash: color.wash, chosen: color.chosen, line: color.line };
    for (const name of ['text', 'muted', 'faint', 'accent', 'good', 'warn', 'danger']) { out[name] = readable(color[name], surfaces, mode); out[`glass-${name}`] = readable(color[name], name === 'text' ? [...glass.plain, ...glass.chosen] : glass.plain, mode, GLASS); }
    out.strong = readable(out.text, surfaces, mode, 7);
    out['on-accent'] = contrast(out.accent, color.bg) >= ENOUGH ? color.bg : contrast(out.accent, WHITE) > contrast(out.accent, BLACK) ? WHITE : BLACK;
    return { ...Object.fromEntries(Object.entries(out).map(([name, value]) => [name, hex(value)])), 'glass-room': String(room), 'glass-terminal': String(terminalRoom(color.bg, rgb(from.terminalText || from.text), mode)), terminal: from.bg };
  }

  // The terminal's own: exactly the published colours, whatever they look like together.
  const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
  function terminal(id, mode) {
    const from = THEMES[id]?.[mode];
    if (!from) return null;
    const ansi = from.ansi.split(' ');
    return { background: from.bg, foreground: from.terminalText || from.text, cursor: from.cursor, cursorAccent: from.cursorText, selectionBackground: from.selection, selectionForeground: from.selectionText, ...Object.fromEntries(ANSI.map((name, at) => [name, ansi[at]])) };
  }

  // The card of a theme in Settings.
  function card(id, mode) {
    const from = THEMES[id]?.[mode];
    if (!from) return DEFAULT_CARD[mode];
    const ansi = from.ansi.split(' ');
    return { bg: from.bg, side: from.side, line: from.line, text: tokens(id, mode).text, dots: [from.accent, ansi[2], ansi[3], ansi[1]] };
  }

  const css = () => Object.keys(THEMES).flatMap(id => ['dark', 'light'].map(mode => `:root[data-colors="${id}"]${mode === 'light' ? '[data-theme="light"]' : ''}{${Object.entries(tokens(id, mode)).map(([name, value]) => `--ct-${name}:${value}`).join(';')}}`)).join('\n');
  // Every theme at once, switched by the page's attributes alone. The default has none (look.js).
  function install(document) {
    if (!document || typeof CSSStyleSheet !== 'function') return;
    const sheet = new CSSStyleSheet(); sheet.replaceSync(css());
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }

  return Object.freeze({ DEFAULT, IDS, valid: id => (IDS.includes(id) ? id : DEFAULT), name: id => THEMES[id]?.name || '', tokens, terminal, card, css, install, contrast: (a, b) => contrast(rgb(a), rgb(b)), glassSurfaces: (bg, mode, clear) => Object.fromEntries(Object.entries(glassSurfaces(rgb(bg), mode, clear)).map(([name, list]) => [name, list.map(hex)])), glassRoom: (bg, text, mode) => glassRoom(rgb(bg), rgb(text), mode) });
});
