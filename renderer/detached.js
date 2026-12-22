'use strict';

// One terminal in a window of its own. The header is dragged by this page:
// main moves the window and, when the pointer is let go over the main window,
// asks the workspace whether a panel there takes the terminal back.
(() => {
  const id = new URLSearchParams(location.search).get('terminal') || '';
  const KEY = 'whitebox:workspace:v2';
  const head = document.querySelector('[data-detached-drag]');
  const titleNode = document.getElementById('detachedTitle');
  const mount = document.getElementById('detachedMount');
  const note = document.getElementById('detachedNote');
  const api = window.whitebox?.terminalWindow;
  let view = null;

  // The workspace's own font settings; this page only reads them.
  function fontSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      return { fontSize: Math.max(11, Math.min(24, Number(saved.fontSize) || 14)), fontFamily: typeof saved.fontFamily === 'string' && saved.fontFamily ? saved.fontFamily : '' };
    } catch { return { fontSize: 14, fontFamily: '' }; }
  }

  function setTitle(value) {
    const detail = value && typeof value === 'object' ? value : { title: value };
    const text = String(detail.title || '').trim();
    if (text) { titleNode.textContent = text; document.title = text; }
    if (detail.color) document.documentElement.style.setProperty('--wb-panel-color', String(detail.color));
  }
  api?.onTitle?.(setTitle);

  function showNote(text) { note.textContent = text; note.hidden = false; }

  async function start() {
    if (!id || !window.WhiteboxTerminal) { showNote('터미널을 찾을 수 없어요.'); return; }
    try {
      const bootstrap = await window.WhiteboxRendererUtils.bootstrap();
      document.documentElement.dataset.platform = String(bootstrap?.platform?.id || '');
    } catch { /* The header keeps its default padding. */ }
    const session = await window.whitebox.terminalGet(id, false).catch(() => null);
    if (session?.title) setTitle(session.title);
    const fonts = fontSettings();
    try {
      view = await window.WhiteboxTerminal.mountTerminal(id, mount, { ...fonts, inputLabel: `${session?.title || ''} 터미널 입력` });
      window.WhiteboxTerminal.focusTerminal(id);
    } catch (error) {
      showNote('이 터미널은 더 이상 실행 중이 아니에요.');
      window.WhiteboxRendererUtils.reportRecoverableError?.('detached-mount', error);
    }
  }

  // The main window changed the font or the theme.
  window.addEventListener('storage', event => {
    if (event.key === KEY && view) {
      const fonts = fontSettings();
      view.setFontSize?.(fonts.fontSize);
      if (fonts.fontFamily) view.setFontFamily?.(fonts.fontFamily);
    }
    if (['whitebox:theme-mode:v1', 'whitebox:theme:v1'].includes(event.key)) {
      const preference = localStorage.getItem('whitebox:theme-mode:v1') || localStorage.getItem('whitebox:theme:v1') || 'dark';
      window.WhiteboxTheme?.setTheme?.(preference, { persist: false });
    }
  });
  window.addEventListener('focus', () => { if (view) window.WhiteboxTerminal.focusTerminal(id); });

  // Header drag: main moves the window to follow the pointer.
  let drag = null;
  head.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || !api) return;
    drag = { pointerId: event.pointerId, x: event.screenX, y: event.screenY, started: false };
    head.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  head.addEventListener('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = { x: event.screenX, y: event.screenY };
    if (!drag.started) {
      if (Math.hypot(point.x - drag.x, point.y - drag.y) < 3) return;
      drag.started = true;
      head.classList.add('is-dragging');
      drag.ready = api.dragStart({ x: drag.x, y: drag.y });
    }
    drag.ready.then(() => api.dragMove(point));
  });
  const finish = (event, cancelled) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const current = drag;
    drag = null;
    head.classList.remove('is-dragging');
    if (head.hasPointerCapture(event.pointerId)) head.releasePointerCapture(event.pointerId);
    if (!current.started) return;
    current.ready.then(() => api.dragEnd({ x: event.screenX, y: event.screenY }, cancelled));
  };
  head.addEventListener('pointerup', event => finish(event, false));
  head.addEventListener('pointercancel', event => finish(event, true));
  head.addEventListener('lostpointercapture', event => finish(event, true));
  // A double click on the header makes the window fill the screen, and back.
  head.addEventListener('dblclick', () => api?.toggleMaximize());

  start();
})();
