'use strict';

// The look of the app, chosen in Settings beside light, dark and system (theme.js):
//   look    'classic' (the default) or 'glass' (Liquid Glass, glass.css)
//   colors  a colour theme (color-themes.js); 'default' is the app's own colours
//   clear   how much comes through the glass, 0 to 100
// Every page that has them loads this in its head, so the first paint is already right: the
// main window, pulled-out windows, the tray popover and the notification popup. They share one
// localStorage, so a choice in Settings reaches the open ones by its `storage` event.
(() => {
  const KEY = 'whitebox:look:v1', DEFAULT = 'classic', LOOKS = Object.freeze([DEFAULT, 'glass']);
  const COLORS_KEY = 'whitebox:colors:v1', CLEAR_KEY = 'whitebox:glass-clear:v1', CLEAR = 60;
  const page = document.documentElement, themes = window.WhiteboxColorThemes;
  const saved = key => { try { return localStorage.getItem(key); } catch (_error) { return null; } };
  const save = (key, value) => { try { localStorage.setItem(key, String(value)); } catch (error) { window.WhiteboxRendererUtils?.reportRecoverableError?.('look-save', error); } };
  const validLook = value => LOOKS.includes(value) ? value : DEFAULT;
  const validColors = value => themes?.valid(value) || 'default';
  const validClear = value => /^\d{1,3}$/u.test(String(value ?? '')) && Number(value) <= 100 ? Number(value) : CLEAR;

  let look = validLook(saved(KEY)), colors = validColors(saved(COLORS_KEY)), clear = validClear(saved(CLEAR_KEY));
  // The defaults leave the page unmarked: no rule of a look or a colour theme can match it.
  function mark() {
    if (look === DEFAULT) delete page.dataset.look; else page.dataset.look = look;
    if (colors === 'default') delete page.dataset.colors; else page.dataset.colors = colors;
    if (look === DEFAULT || clear === CLEAR) page.style?.removeProperty('--lg-clear'); else page.style?.setProperty('--lg-clear', String(clear / 100));
  }
  mark();

  // The window behind the page is glass too on macOS, and has the page's colour until it is drawn
  // (main.js). It answers what that window can do: a window made opaque stays so while it is open.
  let glass = { through: false, restart: false };
  function tellWindow() {
    try {
      window.whitebox?.setLookAppearance?.({ look, colors })?.then?.(answer => {
        if (answer?.look !== look || (glass.through === (answer.through === true) && glass.restart === (answer.restart === true))) return;
        glass = { through: answer.through === true, restart: answer.restart === true };
        window.dispatchEvent(new CustomEvent('whitebox:look-window', { detail: glass }));
      })?.catch?.(() => {});
    } catch (_error) { /* The page stays usable without its window. */ }
  }
  tellWindow();
  // The person asked the system for less transparency, or no longer does: the window's answer is another.
  window.matchMedia?.('(prefers-reduced-transparency: reduce)')?.addEventListener?.('change', tellWindow);

  // All colours change in one step, as between light and dark (motion.css, data-theme-switching),
  // at once and without the circle of light and dark (WhiteboxMotion.spread): two different
  // changes in one running circle could lose one of them. The terminals draw their own colours
  // and follow in the same step.
  function paint() {
    page.dataset.themeSwitching = '';
    mark();
    void page.offsetHeight;
    delete page.dataset.themeSwitching;
    window.dispatchEvent(new CustomEvent('whitebox:look-painted', { detail: { look, colors } }));
  }
  const chosen = () => window.dispatchEvent(new CustomEvent('whitebox:look-chosen', { detail: { look, colors, clear } }));

  function setLook(next, { persist = true } = {}) {
    if (!LOOKS.includes(next)) return false;
    const changed = next !== look;
    look = next;
    if (persist) save(KEY, look);
    if (changed) { paint(); tellWindow(); chosen(); }
    return changed;
  }
  function setColors(next, { persist = true } = {}) {
    if (validColors(next) !== next) return false;
    const changed = next !== colors;
    colors = next;
    if (persist) save(COLORS_KEY, colors);
    if (changed) { paint(); tellWindow(); chosen(); }
    return changed;
  }
  // A drag shows every step and saves once, at its end.
  function setClear(next, { persist = true } = {}) {
    if (!Number.isInteger(next) || next < 0 || next > 100) return false;
    const changed = next !== clear;
    clear = next;
    if (persist) save(CLEAR_KEY, clear);
    if (changed) { mark(); chosen(); }
    return changed;
  }

  // Another window chose, or cleared its storage (then `key` is null).
  window.addEventListener('storage', event => {
    const any = event.key === null, quiet = { persist: false };
    if (any || event.key === KEY) setLook(validLook(saved(KEY)), quiet);
    if (any || event.key === COLORS_KEY) setColors(validColors(saved(COLORS_KEY)), quiet);
    if (any || event.key === CLEAR_KEY) setClear(validClear(saved(CLEAR_KEY)), quiet);
  });

  window.WhiteboxLook = Object.freeze({ KEY, COLORS_KEY, CLEAR_KEY, LOOKS, CLEAR, getLook: () => look, setLook, getColors: () => colors, setColors, getClear: () => clear, setClear, windowGlass: () => glass });
})();
