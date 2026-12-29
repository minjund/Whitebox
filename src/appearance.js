'use strict';

const fs = require('fs');
const colorThemes = require('../renderer/color-themes');

// What the page last told about its looks (renderer/theme.js, renderer/look.js), in
// appearance.json, so that a window has the right background before its page is drawn.
// The app's own look and colours are saved as they always were: { theme }.
const DEFAULTS = Object.freeze({ theme: 'dark', look: 'classic', colors: colorThemes.DEFAULT, system: false });

function clean(value) {
  return {
    theme: value?.theme === 'light' ? 'light' : 'dark',
    look: value?.look === 'glass' ? 'glass' : 'classic',
    colors: colorThemes.valid(value?.colors),
    system: value?.system === true, // light and dark follow the system; only glass needs to know
  };
}

function readAppearance(file) {
  try { return clean(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return { ...DEFAULTS }; }
}

function writeAppearance(file, value) {
  const { theme, look, colors, system } = clean(value);
  fs.writeFileSync(file, JSON.stringify({ theme, ...(colors === colorThemes.DEFAULT ? {} : { colors }), ...(look === 'glass' ? { look, system } : {}) }), 'utf8');
}

// The colours of the windows themselves: behind the page, and of what the system draws on it.
// `own` is the app's, for its own look and colours; glass and the themes have the page's
// (--lg-base in renderer/glass.css, --ct-* in renderer/color-themes.js).
function windowColors({ theme, look, colors }) {
  const tokens = colorThemes.tokens(colors, theme);
  if (tokens) return { own: false, background: tokens.bg, head: tokens.side, strip: tokens.bg, symbol: tokens.muted };
  if (look === 'glass') return theme === 'light' ? { own: false, background: '#f7f9f8', head: '#f7f9f8', strip: '#f7f9f8', symbol: '#2f363c' } : { own: false, background: '#101214', head: '#101214', strip: '#101214', symbol: '#e8ebee' };
  return theme === 'light' ? { own: true, background: '#f6f3ed', head: '#f2f4f0', symbol: '#5d6858' } : { own: true, background: '#050506', head: '#171717', symbol: '#a1a1aa' };
}

module.exports = { readAppearance, writeAppearance, windowColors };
