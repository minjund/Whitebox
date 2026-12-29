'use strict';

// The main window has no OS title bar: the page reaches its top edge and only
// the window buttons stay, drawn by the OS over the page. Turning the overlay
// on is what gives the page env(titlebar-area-*), which follows zoom and full
// screen (renderer/styles-workspace-base.css). Other platforms keep the frame
// their desktop draws.
// macOS: the height of the top row (--wb-top-line in styles-workspace-clean.css), with the 14 px
// window buttons in its middle. Windows: the usual height of its caption buttons.
const ROW_HEIGHT = 52, LIGHTS_HEIGHT = 14, CAPTION_HEIGHT = 32;

// Windows fills the strip behind its caption buttons itself, so it has to
// match the workspace background (--clean-bg in styles-workspace-clean.css).
// A colour theme or the glass look brings its own (windowColors in src/appearance.js).
function captionColors(theme, colors) {
  if (colors && !colors.own) return { color: colors.strip, symbolColor: colors.symbol, height: CAPTION_HEIGHT };
  return theme === 'light'
    ? { color: '#fafbf9', symbolColor: '#5d6858', height: CAPTION_HEIGHT }
    : { color: '#080808', symbolColor: '#a1a1aa', height: CAPTION_HEIGHT };
}

function mainWindowChrome(platform, theme, colors) {
  if (platform === 'darwin') {
    return { titleBarStyle: 'hidden', titleBarOverlay: { height: ROW_HEIGHT }, trafficLightPosition: { x: 18, y: (ROW_HEIGHT - LIGHTS_HEIGHT) / 2 } };
  }
  if (platform === 'win32') return { titleBarStyle: 'hidden', titleBarOverlay: captionColors(theme, colors) };
  return {};
}

// The page recolors itself; the caption buttons are the window's.
function syncMainWindowChrome(window, platform, theme, colors) {
  if (platform === 'win32') window.setTitleBarOverlay(captionColors(theme, colors));
}

module.exports = { mainWindowChrome, syncMainWindowChrome };
