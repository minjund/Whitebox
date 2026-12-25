'use strict';

// Only the development app loads this (src/devAppearance.js). It adds a label
// that says so: at the start of the main window's status bar, or in a pulled-out
// terminal window's header. It is plain text, so it takes no focus.
window.WhiteboxDevMarker = info => {
  if (document.querySelector('.wb-dev-marker')) return;
  const marker = document.createElement('span');
  marker.className = 'wb-dev-marker';
  marker.dataset.i18nParams = JSON.stringify({ path: info.path, branch: info.branch });
  marker.dataset.i18nTitle = info.branch ? 'app.dev_marker.tooltip_branch' : 'app.dev_marker.tooltip';
  marker.dataset.i18n = 'app.dev_marker.label';
  // A click on it must not pull the focus out of a terminal.
  marker.addEventListener('mousedown', event => event.preventDefault());
  // A colored edge that is seen before anything is read; it takes no clicks.
  const edge = document.createElement('div');
  edge.className = 'wb-dev-edge';
  edge.setAttribute('aria-hidden', 'true');

  const place = () => {
    const host = document.querySelector('#terminalWorkspace .wb-status, #detachedPane .wb-detached-head');
    if (!host) return false;
    host.prepend(marker);
    document.body.append(edge);
    window.WhiteboxI18n?.translateTree(marker);
    return true;
  };
  if (place()) return;
  const observer = new MutationObserver(() => { if (place()) observer.disconnect(); });
  observer.observe(document.body, { childList: true, subtree: true });
};
