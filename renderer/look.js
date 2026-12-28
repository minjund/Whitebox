'use strict';

// The look of the app: 'classic' (the default) or 'glass' (Liquid Glass). It is
// a choice of its own beside light, dark and system (theme.js). Every page that
// has a glass look loads this in its head, so the first paint is already right:
// the main window, pulled-out windows, the tray popover and the notification
// popup. They share one localStorage, so a choice in Settings reaches the open
// ones by its `storage` event. The looks themselves are CSS (glass.css).
(() => {
  const KEY = 'whitebox:look:v1', DEFAULT = 'classic', LOOKS = Object.freeze([DEFAULT, 'glass']);
  const page = document.documentElement;
  const valid = value => LOOKS.includes(value) ? value : DEFAULT;

  function read() {
    try { return valid(localStorage.getItem(KEY)); } catch (_error) { return DEFAULT; }
  }

  let look = read();
  // The classic look has no attribute: no rule of the glass look can match it.
  function mark() {
    if (look === DEFAULT) delete page.dataset.look; else page.dataset.look = look;
  }
  mark();

  // All colours change in one step, as between light and dark (motion.css, data-theme-switching).
  function paint() {
    if ((page.dataset.look || DEFAULT) === look) return;
    page.dataset.themeSwitching = '';
    mark();
    void page.offsetHeight;
    delete page.dataset.themeSwitching;
  }

  // At once and without the circle of light and dark (WhiteboxMotion.spread): two
  // different changes in one running circle could lose one of them.
  function setLook(next, { persist = true } = {}) {
    if (!LOOKS.includes(next)) return false;
    const changed = next !== look;
    look = next;
    if (persist) {
      try { localStorage.setItem(KEY, look); } catch (error) { window.WhiteboxRendererUtils?.reportRecoverableError?.('look-save', error); }
    }
    if (!changed) return false;
    paint();
    window.dispatchEvent(new CustomEvent('whitebox:look-chosen', { detail: { look } }));
    return true;
  }

  // Another window chose, or cleared its storage (then `key` is null).
  window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) setLook(read(), { persist: false });
  });

  window.WhiteboxLook = Object.freeze({ KEY, LOOKS, getLook: () => look, setLook });
})();
