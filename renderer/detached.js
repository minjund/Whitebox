'use strict';

// One terminal in a window of its own, shown as a terminal or as its chat.
// The header is dragged by this page: main moves the window and, when the
// pointer is let go over the main window, asks the workspace whether a panel
// there takes the terminal back.
//
// The chat is the workspace's own (renderer/terminal-chat.js). What it needs
// to know of the terminal's AI, the main window sends after each refresh
// (detached:state); messages still on their way go back to it, so its
// refresh keeps them, and the chosen view is saved there too.
(() => {
  const params = new URLSearchParams(location.search);
  const id = params.get('terminal') || '';
  const KEY = 'whitebox:workspace:v2';
  const head = document.querySelector('[data-detached-drag]');
  const pane = document.getElementById('detachedPane');
  const titleNode = document.getElementById('detachedTitle');
  const mount = document.getElementById('detachedMount');
  const preview = document.getElementById('detachedPreview');
  const note = document.getElementById('detachedNote');
  const chatButton = document.getElementById('detachedChat');
  const api = window.whitebox?.terminalWindow;
  let view = null;
  let started = false;
  let state = { session: null, member: null, groupId: '', jobs: [], mode: 'terminal' };
  let chat = null;

  chatButton.dataset.chatTerminal = id;
  pane.dataset.terminalId = id;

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
    if (text && titleNode.textContent !== text) {
      const renamed = Boolean(titleNode.textContent);
      titleNode.textContent = text;
      // The first name is the window as it opens, not a change.
      if (renamed) window.WhiteboxMotion?.enter(titleNode, { from: 'none' });
    }
    if (text) document.title = text;
    if (detail.color) document.documentElement.style.setProperty('--wb-panel-color', String(detail.color));
  }
  api?.onTitle?.(setTitle);

  // Pinned: the window stays above every other window until unpinned.
  const pinButton = document.getElementById('detachedPin');
  function showPinned(value) {
    const pinned = value === true;
    pinButton.setAttribute('aria-pressed', String(pinned));
    const label = pinned ? '고정 풀기' : '항상 위에 고정';
    pinButton.title = label; pinButton.setAttribute('aria-label', label);
  }
  api?.onPinned?.(showPinned);
  pinButton.addEventListener('click', async () => {
    // The pin turns into place at the press.
    window.WhiteboxMotion?.play(pinButton.querySelector('svg'), [{ rotate: '-35deg' }, { rotate: '0deg' }]);
    try { showPinned(await api?.setPinned?.(pinButton.getAttribute('aria-pressed') !== 'true')); } catch {}
  });

  function showNote(text) {
    const appeared = note.hidden;
    note.textContent = text;
    note.hidden = false;
    if (appeared) window.WhiteboxMotion?.enter(note, { from: 'none' });
  }

  // While the window is being torn off it only shows the pane's picture.
  api?.onPreview?.(detail => {
    setTitle(detail);
    if (typeof detail?.snapshot === 'string' && detail.snapshot.startsWith('data:image/') && !view) { preview.src = detail.snapshot; preview.hidden = false; }
  });

  function makeChat() {
    if (chat || !window.WhiteboxTerminalChat || !window.WhiteboxWorkspaceI18n) return;
    const terminal = window.WhiteboxTerminal;
    chat = window.WhiteboxTerminalChat({
      root: document.getElementById('terminalWorkspace'),
      api: window.whitebox,
      t: window.WhiteboxWorkspaceI18n.t,
      esc: window.WhiteboxRendererUtils.esc,
      activeId: () => id,
      session: key => (key === id ? state.session : null),
      member: key => (key === id ? state.member : null),
      groupId: key => (key === id ? state.groupId : ''),
      panes: () => new Map([[id, { node: pane }]]),
      readTerminal: key => terminal.readTerminal(key),
      readInputBox: (key, provider) => terminal.readInputBox(key, provider),
      visibleIds: () => [id],
      // The chosen view is kept by the workspace, with the rest of its state.
      save: () => { if (chat) { state.mode = chat.modeOf(id); api?.setMode?.(state.mode); } },
      report: (message, key) => window.WhiteboxRendererUtils.reportRecoverableError?.('detached-chat', new Error(`${key || id}: ${message}`)),
      freshSync: () => Promise.resolve(api?.freshSync?.()).catch(() => false),
      focusTerminal: key => requestAnimationFrame(() => terminal.focusTerminal(key)),
      // The workspace notices the sent message in its next refresh.
      submitted: () => {},
    });
  }

  // Messages typed here and not yet confirmed: the workspace's refresh must
  // keep them (and keep this screen current) as it does for its own chats.
  let sentJobs = '';
  function reportJobs() {
    if (!chat) return;
    const value = { pending: chat.pendingJobs(), busy: chat.busyTargets().length > 0 };
    const key = JSON.stringify(value);
    if (key === sentJobs) return;
    sentJobs = key;
    api?.chatJobs?.(value);
  }
  setInterval(reportJobs, 400);

  api?.onState?.(value => {
    if (!value || typeof value !== 'object') return;
    state = { ...state, ...value, jobs: Array.isArray(value.jobs) ? value.jobs : [] };
    if (value.title || value.color) setTitle(value);
    if (!chat || !started) return;
    chat.setModeOf(id, state.mode === 'chat' ? 'chat' : 'terminal');
    chat.observe(state.jobs);
    reportJobs();
  });

  async function start() {
    if (started) return;
    started = true;
    if (!id || !window.WhiteboxTerminal) { showNote('터미널을 찾을 수 없어요.'); return; }
    // Ask the workspace for its view of this terminal's AI now, not at its next refresh.
    Promise.resolve(api?.freshSync?.()).catch(() => {});
    try {
      const bootstrap = await window.WhiteboxRendererUtils.bootstrap();
      document.documentElement.dataset.platform = String(bootstrap?.platform?.id || '');
    } catch { /* The header keeps its default padding. */ }
    const session = await window.whitebox.terminalGet(id, false).catch(() => null);
    if (session?.title) setTitle(session.title);
    if (session && !state.session) state.session = session;
    const fonts = fontSettings();
    try {
      view = await window.WhiteboxTerminal.mountTerminal(id, mount, { ...fonts, inputLabel: `${session?.title || ''} 터미널 입력` });
    } catch (error) {
      showNote('이 터미널은 더 이상 실행 중이 아니에요.');
      window.WhiteboxRendererUtils.reportRecoverableError?.('detached-mount', error);
    }
    // The picture stays until the terminal has drawn once.
    requestAnimationFrame(() => requestAnimationFrame(() => { preview.hidden = true; preview.removeAttribute('src'); }));
    makeChat();
    if (chat) {
      chat.setModeOf(id, state.mode === 'chat' ? 'chat' : 'terminal');
      chat.observe(state.jobs);
    }
    if (chat?.isChat(id)) chat.focus(id); else if (view) window.WhiteboxTerminal.focusTerminal(id);
  }

  // The main window changed the font or the theme.
  window.addEventListener('storage', event => {
    if (event.key === KEY && view) {
      const fonts = fontSettings();
      view.setFontSize?.(fonts.fontSize);
      if (fonts.fontFamily) view.setFontFamily?.(fonts.fontFamily);
    }
    // Its chat follows the workspace's language, as it does the theme.
    if (event.key === 'whitebox:locale:v1' && window.WhiteboxI18n?.setLocale(event.newValue)) { window.WhiteboxWorkspaceI18n?.retranslate(); chat?.render(); }
    if (['whitebox:theme-mode:v1', 'whitebox:theme:v1'].includes(event.key)) {
      const preference = localStorage.getItem('whitebox:theme-mode:v1') || localStorage.getItem('whitebox:theme:v1') || 'dark';
      window.WhiteboxTheme?.setTheme?.(preference, { persist: false });
    }
  });
  window.addEventListener('focus', () => {
    if (chat?.isChat(id)) chat.focus(id);
    else if (view) window.WhiteboxTerminal.focusTerminal(id);
  });

  // Header drag: main moves the window to follow the pointer.
  let drag = null;
  head.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || !api || event.target.closest('button')) return;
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
  head.addEventListener('dblclick', event => { if (!event.target.closest('button')) api?.toggleMaximize(); });

  // A window torn off a pane waits until it is let go; one opened again after
  // a restart (or by the sidebar) starts at once.
  if (params.get('preview') === '1') api?.onActivate?.(() => start());
  else start();
})();
