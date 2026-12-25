'use strict';

// The main window has no OS title bar: the page reaches its top edge and only
// the window buttons stay, drawn by the OS over the page. Turning the overlay
// on is what gives the page env(titlebar-area-*), which follows zoom and full
// screen (renderer/styles-workspace-base.css). Other platforms keep the frame
// their desktop draws.
const OVERLAY_HEIGHT = 32;

// Windows fills the strip behind its caption buttons itself, so it has to
// match the workspace background (--clean-bg in styles-workspace-clean.css).
function captionColors(theme) {
  return theme === 'light'
    ? { color: '#fafbf9', symbolColor: '#5d6858', height: OVERLAY_HEIGHT }
    : { color: '#080808', symbolColor: '#a1a1aa', height: OVERLAY_HEIGHT };
}

function mainWindowChrome(platform, theme) {
  if (platform === 'darwin') {
    return { titleBarStyle: 'hidden', titleBarOverlay: { height: OVERLAY_HEIGHT }, trafficLightPosition: { x: 14, y: 9 } };
  }
  if (platform === 'win32') return { titleBarStyle: 'hidden', titleBarOverlay: captionColors(theme) };
  return {};
}

// The page recolors itself; the caption buttons are the window's.
function syncMainWindowChrome(window, platform, theme) {
  if (platform === 'win32') window.setTitleBarOverlay(captionColors(theme));
}

module.exports = { mainWindowChrome, syncMainWindowChrome };
