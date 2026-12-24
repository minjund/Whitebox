'use strict';
// Chat panes: a Claude or Codex terminal can be read as a conversation inside its
// own pane on the shared canvas. The bubbles come from that terminal's own
// transcript (no model call). A message typed here goes to that exact AI session
// through the guarded collaboration delivery: while the AI works it goes in at
// once and the AI takes it at its next gap; "stop and send" ends the current
// turn first. It waits only for a terminal draft or question, and is never
// resent after a restart. "/" lists the AI's commands and skills.
// The terminal keeps running and keeps its size under the chat.
window.WhiteboxTerminalChat = function createTerminalChat(context) {
  const { root, api, t, esc } = context;
  const ui = window.WhiteboxWorkspaceUI;
  const PROVIDERS = ['claude', 'codex'];
  const POLL_MS = 1500;
  const modes = new Map();          // id -> { creationId, mode: 'chat' | 'terminal' }
  const queues = new Map();         // id -> messages typed here, until the transcript shows them
  const views = new Map();          // id -> { creationId, revision, messages, truncated, working, error }
  const loading = new Set(), flushing = new Set();
  const nodes = new Map();          // id -> chat element inside the pane
  const watchers = new Map();       // id -> ResizeObserver keeping the log's place
  const placed = new Map();         // id -> the element the pane was last laid out in
  const attachments = new Map();    // id -> files picked, pasted or dropped, not sent yet
  // What motion goes by (showChanges); nothing else reads these.
  const drawnTurns = new Map();     // id -> the turns of the last drawn log
  const readAt = new Map();         // id -> when its conversation was last read
  const shownAt = new WeakMap();    // chat node -> when its log was last shown (again)
  const stages = new WeakMap();     // chat node -> what its last picture held
  const pressed = new WeakMap();    // chat node -> key of the row just opened or closed
  const asked = new WeakMap();      // chat node -> { show, name } of the question last drawn
  const handsOn = new WeakMap();    // chat node -> when its log was last scrolled or pressed (Infinity: held down)
  const copied = new WeakMap();     // chat node -> { index, text } of the copy button just pressed
  const greeted = new WeakSet();    // messages typed here that have been drawn once
  const entering = new Set();       // ids the person just turned into a chat
  const MAX_FILES = 10, MAX_FILE_BYTES = 20 * 1024 * 1024;
  const CHAT_ICONS = {
    plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  };
  let modeKey = '';

  const session = id => context.session(id);
  const member = id => context.member(id);
  // The AI running in this exact terminal process, as the last sync saw it.
  function supported(id) {
    const s = session(id), m = member(id);
    return Boolean(s?.status === 'running' && m && m.creationId === s.creationId && m.pid === s.pid
      && m.providerPid > 0 && PROVIDERS.includes(m.provider));
  }
  function mode(id) {
    const s = session(id), saved = modes.get(id);
    return saved && s && saved.creationId === s.creationId ? saved.mode : 'terminal';
  }
  const isChat = id => mode(id) === 'chat' && supported(id);
  function setMode(id, value) {
    const s = session(id);
    if (!s) return;
    if (value === 'chat') modes.set(id, { creationId: s.creationId, mode: 'chat' });
    else modes.delete(id);
  }

  // An opened tool or thinking row reads its whole text from the transcript.
  const chatRender = window.WhiteboxChatRender({ t, esc,
    loadDetail: (id, rowId) => api.terminalConversationDetail({ id, creationId: session(id)?.creationId || '', rowId }),
    onDetail: id => renderPane(id) });
  const { markdown, toggle, copies, workLabel, toolDetail, turnHtml, turnsOf, stepsOf, slashMenu } = chatRender;
  const commands = new Map();       // id -> { at, providerPid, promise } of the "/" list
  const menus = new Map();          // id -> slash menu of the pane's composer
  const SENDER = { claude: 'Claude', codex: 'Codex' };
  // A dialog on the terminal (a menu, a question) means the AI waits on the person, not works.
  const working = id => Boolean((views.get(id)?.working || member(id)?.activity?.state === 'working')
    && member(id)?.activity?.state !== 'waiting' && !terminalQuestion(id));

  const WAIT = {
    working: '앞 작업이 끝나면 보낼게요',
    previous: '앞 작업이 끝나면 보낼게요',
    draft: '터미널 입력창에 쓰던 글이 있어서 기다려요',
    prompt: '터미널의 질문에 먼저 답해 주세요',
    screen: '터미널 상태를 확인하는 중이에요',
    connection: '터미널 상태를 확인하는 중이에요',
  };
  const same = (a, b) => chatRender.sameMessage(a, b);

  function logHtml(id) {
    const view = views.get(id), parts = [];
    if (!view) parts.push(`<p class="wb-chat-empty">${esc(t('대화를 불러오는 중…'))}</p>`);
    else if (view.error) parts.push(`<p class="wb-chat-empty">${esc(view.error)}</p>`);
    else {
      // Earlier rows load as the log is scrolled to the top, back to the first conversation.
      if (view.history) parts.push(chatRender.history.topHtml(view.history));
      if (!view.messages.length) parts.push(`<p class="wb-chat-empty">${esc(t('아직 대화가 없어요. 아래에 첫 요청을 써 보세요.'))}</p>`);
      copies.set(id, []);
      const busy = working(id), sender = SENDER[member(id)?.provider] || '';
      const turns = turnsOf(view.messages);
      drawnTurns.set(id, turns);
      turns.forEach((turn, index) => parts.push(turnHtml(id, turn, busy && index === turns.length - 1, sender)));
    }
    for (const row of waitingElsewhere(id, view)) parts.push(`<div class="wb-chat-msg is-user is-pending" data-state="waiting"><div class="wb-chat-bubble">${chatRender.userTextHtml(row.text)}</div><div class="wb-chat-status">${esc(t('작업 중에 넣었어요 · AI가 틈이 나면 읽어요'))}</div></div>`);
    for (const item of queues.get(id) || []) {
      // A message main put off is offered again at each refresh. Shown as
      // "보내는 중…" for that moment, its line and buttons blinked: it keeps its
      // waiting line, and its buttons wait (disabled) for the answer.
      const retrying = item.state === 'sending' && Boolean(item.reason) && !item.interrupt;
      const state = retrying ? 'queued' : item.state, off = retrying ? ' disabled' : '';
      const status = state === 'sending' ? t(item.interrupt ? '작업을 멈추고 보내는 중…' : '보내는 중…')
        : state === 'sent' && item.cancelling ? t('보내기를 취소하는 중…')
        : state === 'sent' ? t(item.job?.interrupted || item.stopping ? '작업을 멈추고 보냈어요' : item.taken ? 'AI가 이미 이 메시지를 읽고 작업 중이에요' : item.job?.midTurn ? '작업 중에 넣었어요 · AI가 틈이 나면 읽어요' : '보냈어요')
          : state === 'failed' ? `${t('보내지 못했어요')} · ${item.error || ''}`
            : t(WAIT[item.reason] || '보낼 차례를 기다려요');
      const actions = state === 'failed' ? `<button type="button" data-chat-retry="${esc(item.id)}">${esc(t('다시 보내기'))}</button><button type="button" data-chat-discard="${esc(item.id)}">${esc(t('지우기'))}</button>`
        : state === 'queued' ? `${item.reason === 'draft' ? `<button type="button" data-chat-clear="${esc(item.id)}"${off}>${esc(t('그 글 지우고 보내기'))}</button>` : item.reason === 'prompt' ? '' : `<button type="button" data-chat-force="${esc(item.id)}"${off}>${esc(t('멈추고 보내기'))}</button>`}<button type="button" data-chat-discard="${esc(item.id)}"${off}>${esc(t('취소'))}</button>`
          // Sent while the AI works: it waits for the AI's next gap; this stops the turn so it goes now.
          // Claude still holds it in its queue: it can also be taken back (into the composer).
          : item.state === 'sent' && item.job?.midTurn && !item.stopping && !item.cancelling && !item.taken && working(id) && waitingInTerminal(id)
            ? `<button type="button" data-chat-stopsend="${esc(item.id)}">${esc(t('멈추고 보내기'))}</button>${member(id)?.provider === 'claude' ? `<button type="button" data-chat-unsend="${esc(item.id)}">${esc(t('보내기 취소'))}</button>` : ''}` : '';
      parts.push(`<div class="wb-chat-msg is-user is-pending" data-state="${esc(state)}"><div class="wb-chat-bubble">${chatRender.userTextHtml(item.text)}</div><div class="wb-chat-status">${esc(status)}${actions}</div></div>`);
    }
    const activity = member(id)?.activity;
    if (working(id)) {
      // The elapsed time ticks in place (data-chat-since), so the log's HTML stays the same.
      // One phrase for what the AI is doing now ("파일 읽는 중"); the edited file is in the tooltip.
      const since = Number(activity?.turn?.since) || 0, progress = activity?.progress, doing = doingText(progress) || t('작업 중');
      const file = progress?.kind === 'edit' && progress.phase !== 'after' && progress.detail ? String(progress.detail) : '';
      parts.push(`<div class="wb-chat-working" role="status"${file ? ` title="${esc(file)}"` : ''}><i aria-hidden="true"></i><span class="wb-chat-working-doing">${esc(doing)}</span>${since ? `<span class="wb-chat-working-sep">·</span><time data-chat-since="${since}">${esc(elapsed(since))}</time>` : ''}</div>`);
    }
    parts.push(backgroundHtml(activity));
    return parts.join('');
  }

  // Work the AI started that runs on without it (a helper AI, a background
  // command, a monitor): its own row under the conversation, not "작업 중".
  // The answer can be over while these still run.
  const BACKGROUND_KIND = { agent: '도움 AI', command: '명령', monitor: '모니터' };
  function backgroundHtml(activity) {
    const items = (Array.isArray(activity?.background?.items) ? activity.background.items : [])
      .filter(item => item && typeof item.label === 'string' && ['running', 'waiting'].includes(item.state));
    if (!items.length) return '';
    const count = Math.max(items.length, Number(activity.background.count) || 0);
    const rows = items.slice(0, 6).map(item => {
      const since = Date.parse(item.startedAt) || 0, kind = BACKGROUND_KIND[item.kind] || BACKGROUND_KIND.command;
      return `<li data-kind="${esc(item.kind || 'command')}"><span class="wb-chat-background-kind">${esc(t(kind))}</span><span class="wb-chat-background-label">${esc(item.label)}</span>${since ? `<time data-chat-since="${since}">${esc(elapsed(since))}</time>` : ''}</li>`;
    }).join('');
    const more = count > 6 ? `<li class="wb-chat-background-more">${esc(t('외 {n}개').replace('{n}', String(count - 6)))}</li>` : '';
    return `<div class="wb-chat-background" role="status"><div class="wb-chat-background-head"><i aria-hidden="true"></i><span>${esc(t('백그라운드에서 {n}개 돌고 있어요').replace('{n}', String(count)))}</span></div><ul>${rows}${more}</ul></div>`;
  }

  // Messages the AI holds that were not sent from this chat's own list (typed in
  // the terminal, sent from the phone, or sent before the window was reloaded).
  function waitingElsewhere(id, view) {
    const own = (queues.get(id) || []).filter(item => ['sending', 'sent'].includes(item.state)).map(item => item.text);
    // Claude can write the message into the conversation a moment before it
    // takes it off its queue: shown there, it is not shown again as waiting.
    const users = (view?.messages || []).filter(message => message.role === 'user');
    return (view?.working && view.waiting || []).filter(row => !users.some(message => same(message.text, row.text) && Date.parse(message.timestamp) >= (Date.parse(row.timestamp) || 0) - 5000)).filter(row => {
      const at = own.findIndex(text => same(text, row.text));
      if (at >= 0) own.splice(at, 1);
      return at < 0;
    });
  }
  // A sent message leaves once the conversation shows it. Until then it stays
  // while the AI holds it or its delivery still runs, however long that is. An
  // attached image is recorded in other words, so its message goes by time.
  const lastDivider = view => (view?.messages || []).findLast(message => message.role === 'divider')?.id || '';
  function gone(item, view, users) {
    const shown = users.some(message => same(message.text, item.text) && Date.parse(message.timestamp) >= item.at - 5000);
    // A send reported as failed can still have reached the AI (its answer was
    // lost on the way back). Once the conversation shows it or the AI holds it,
    // it was delivered: the failed copy goes. It showed the message twice, and
    // "다시 보내기" sent it to the AI a second time.
    if (item.state === 'failed' && item.tried) return shown || (view?.waiting || []).some(row => same(row.text, item.text));
    if (item.state !== 'sent') return false;
    if (shown) return true;
    // A sent /clear (/new, /reset, /resume) is shown as the new-conversation line:
    // its own bubble goes when that line comes, not when its job ends.
    if (typeof item.divider === 'string' && window.WhiteboxTerminalReviewTurns?.conversationReset?.(item.text) === 'clear'
      && lastDivider(view) && lastDivider(view) !== item.divider) return true;
    if (/^[/!]/u.test(item.text.trim()) && item.job?.state && item.job.state !== 'running' && !(view.waiting || []).some(row => same(row.text, item.text))) return true;
    if (Date.now() - item.sentAt <= (item.job?.midTurn ? 900000 : 120000)) return false;
    if ((view.waiting || []).some(row => same(row.text, item.text))) return false;
    return item.job?.state !== 'running' || /^(?:\/|[A-Za-z]:\\)[^\n]*\.(?:png|jpe?g|gif|webp)$/imu.test(item.text);
  }
  // A message typed mid-turn still waits in the AI: Claude says so in its input
  // box until the turn takes it in (then stopping would stop its own answer).
  // Codex shows no such line; its message waits until the turn ends.
  function waitingInTerminal(id) {
    if (member(id)?.provider !== 'claude') return true;
    return /Press up to edit queued messages/u.test(String(context.readTerminal(id) || '').split('\n').slice(-30).join('\n'));
  }
  // What the AI is doing now, in words (from its own log, src/terminalProgress.js).
  // One short phrase; a tool's target (a file, "log") is not part of it.
  const DOING = {
    test: ['테스트 실행 중', '테스트 결과 확인 중'], build: ['빌드 중', '빌드 결과 확인 중'], install: ['패키지 설치 중', '설치 결과 확인 중'],
    git: ['git 실행 중', 'git 결과 확인 중'], read: ['파일 읽는 중', '읽은 내용 정리 중'], search: ['코드 검색 중', '검색 결과 확인 중'],
    edit: ['파일 수정 중', '수정 내용 확인 중'], web: ['웹에서 확인 중', '웹 결과 정리 중'], agent: ['도움 AI가 작업하는 중', '도움 AI 결과 확인 중'],
    plan: ['작업 계획 정리 중', '작업 계획 정리 중'], ask: ['질문 준비 중', '질문 준비 중'], skill: ['스킬 실행 중', '스킬 결과 확인 중'],
    mcp: ['연결 도구 사용 중', '도구 결과 확인 중'], command: ['명령 실행 중', '명령 결과 확인 중'], tool: ['도구 사용 중', '도구 결과 확인 중'],
    wait: ['백그라운드 결과 기다리는 중', '백그라운드 결과 확인 중'], monitor: ['모니터 켜는 중', '모니터 결과 확인 중'],
    thinking: ['생각 중', '생각 중'], note: ['답변 작성 중', '답변 작성 중'], retry: ['오류가 나서 다시 시도하는 중', '오류가 나서 다시 시도하는 중'],
    limit: ['사용 한도가 풀리길 기다리는 중', '사용 한도가 풀리길 기다리는 중'],
  };
  function doingText(progress) {
    const words = progress && DOING[progress.kind];
    if (!words) return '';
    return t(words[progress.phase === 'after' ? 1 : 0]);
  }
  function elapsed(since) {
    const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000)), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
    if (hours) return t('{h}시간 {m}분').replace('{h}', String(hours)).replace('{m}', String(minutes % 60));
    if (minutes) return t('{m}분 {s}초').replace('{m}', String(minutes)).replace('{s}', String(seconds % 60));
    return t('{s}초').replace('{s}', String(seconds));
  }

  // The button's word, not the state "멈춤" (Stopped) the shared table already has.
  const stopLabel = () => ({ en: 'Stop', 'zh-CN': '停止' })[window.WhiteboxI18n?.getLocale?.()] || '멈춤';
  // The stop button's word is not in the shared table ('멈춤' there means stopped).
  if (typeof window.addEventListener === 'function') window.addEventListener('whitebox:locale-changed', () => {
    for (const node of nodes.values()) {
      const button = node.querySelector('.wb-chat-stop');
      if (!button) continue;
      button.setAttribute('aria-label', stopLabel());
      button.querySelector('span').textContent = stopLabel();
    }
  });
  function chatNode(id) {
    let node = nodes.get(id);
    if (node?.isConnected) return node;
    watchers.get(id)?.disconnect();
    const pane = context.panes().get(id);
    if (!pane) return null;
    node = document.createElement('div');
    node.className = 'wb-chat';
    // The composer follows affectUI's free parts: a 14px card with a 1px ring, a Text Area
    // (13.5px / 20px, growing with the text) and 32px icon buttons. Files and images ride
    // above the text; they reach the AI as file paths it can open.
    window.WhiteboxWorkspaceI18n.mount(node)`<div class="wb-chat-log" role="log" aria-live="polite" tabindex="0"></div><div class="wb-chat-notice" hidden></div><div class="wb-chat-usage" hidden></div><form class="wb-chat-composer is-rich"><div class="wb-chat-slash motion-pop" role="listbox" aria-label="명령과 스킬" hidden></div><div class="wb-chat-files" hidden></div><textarea rows="1" aria-label="AI에게 보낼 메시지" placeholder="AI에게 보낼 메시지"></textarea><div class="wb-chat-bar"><button type="button" class="wb-chat-tool" data-chat-attach title="파일·이미지 첨부" aria-label="파일·이미지 첨부">${CHAT_ICONS.plus}</button><button type="button" class="wb-chat-model" data-chat-model hidden><span class="wb-chat-model-name"></span>${CHAT_ICONS.down}</button><span class="wb-chat-hint">이미지는 끌어 놓거나 붙여 넣어도 돼요</span><span class="wb-chat-spacer"></span><button type="button" class="wb-chat-stop" title="지금 하던 작업을 멈춰요" aria-label="${esc(stopLabel())}" hidden>${CHAT_ICONS.stop}<span>${esc(stopLabel())}</span></button><button type="submit" class="wb-chat-send" title="보내기 (Enter)">${CHAT_ICONS.up}<span class="wb-chat-sr">보내기</span></button></div><input type="file" multiple hidden data-chat-file-input></form><div class="wb-chat-drop motion-fade" hidden>여기에 놓으면 첨부돼요</div>`;
    pane.node.querySelector('.wb-terminal-mount').after(node);
    drawFileRows(node.querySelector('.wb-chat-files'), ''); // so that the first file is an arrival
    const input = node.querySelector('textarea');
    const slashBox = node.querySelector('.wb-chat-slash');
    const menu = slashMenu({ input, box: slashBox, load: () => slashCommands(id),
      paint: (write, rows) => { const M = window.WhiteboxMotion; if (M) M.travel(slashBox, { selected: '[aria-selected=true]', scope: rows }, write); else write(); } });
    menus.set(id, menu);
    input.addEventListener('keydown', event => {
      // A recalled "/command" would open the command list; ↑/↓ keep going through what was sent.
      if (!(recalls.get(input)?.shown === input.value && /^Arrow(?:Up|Down)$/u.test(event.key)) && menu.keydown(event)) return;
      // Tab takes the AI's own suggestion shown in the empty box, as in the terminal.
      if (event.key === 'Tab' && !event.shiftKey && !input.value && node.dataset.suggestion) { event.preventDefault(); input.value = node.dataset.suggestion; input.dispatchEvent(new Event('input', { bubbles: true })); return; }
      if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.isComposing
        && recall(id, input, event.key === 'ArrowUp')) { event.preventDefault(); return; }
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); submit(id, input, { interrupt: event.metaKey || event.ctrlKey }); }
    });
    node.querySelector('form').addEventListener('submit', event => { event.preventDefault(); submit(id, input); });
    node.querySelector('.wb-chat-stop').addEventListener('click', () => stop(id));
    // The text box grows with its text up to 10 lines, then scrolls.
    const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 220)}px`; };
    input.addEventListener('input', fit);
    const picker = node.querySelector('[data-chat-file-input]');
    picker.addEventListener('change', () => { addFiles(id, [...picker.files]); picker.value = ''; });
    input.addEventListener('paste', event => {
      const files = [...(event.clipboardData?.files || [])];
      if (!files.length) return;
      event.preventDefault();
      addFiles(id, files);
    });
    const form = node.querySelector('form'), drop = node.querySelector('.wb-chat-drop');
    const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
    node.addEventListener('dragover', event => { if (!carriesFiles(event)) return; event.preventDefault(); drop.hidden = false; });
    node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) drop.hidden = true; });
    node.addEventListener('drop', event => {
      if (!carriesFiles(event)) return;
      event.preventDefault(); drop.hidden = true;
      addFiles(id, [...event.dataTransfer.files]);
      input.focus();
    });
    form.addEventListener('click', event => {
      if (event.target.closest('[data-chat-attach]')) { picker.click(); return; }
      const remove = event.target.closest('[data-chat-unattach]');
      if (remove) { removeFile(id, remove.dataset.chatUnattach); input.focus(); }
    });
    node.addEventListener('click', event => {
      const link = event.target.closest('a[data-chat-link]');
      if (link) { event.preventDefault(); if (/^https?:\/\//u.test(link.href)) api.openExternal?.(link.href)?.catch?.(() => {}); return; }
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.chatToggle) {
        // The pressed row stays where it is on screen while it opens or closes.
        const log = node.querySelector('.wb-chat-log');
        anchors.set(node, { key: button.dataset.chatToggle, top: button.getBoundingClientRect().top - log.getBoundingClientRect().top, at: Date.now() });
        pressed.set(node, button.dataset.chatToggle);
        toggle(id, button.dataset.chatToggle); renderPane(id); return;
      }
      if (button.dataset.chatOlder !== undefined) { loadOlder(id); return; }
      if (button.dataset.chatModel !== undefined) { pickModel(id); return; }
      if (button.dataset.chatCopy !== undefined) {
        const text = copies.get(id)?.[Number(button.dataset.chatCopy)];
        if (typeof text === 'string') Promise.resolve(api.writeClipboard ? api.writeClipboard(text) : navigator.clipboard?.writeText(text)).then(() => {
          const mark = { index: button.dataset.chatCopy, text };
          copied.set(node, mark); markCopied(id, node);
          setTimeout(() => { if (copied.get(node) !== mark) return; copied.delete(node); for (const item of node.querySelectorAll('[data-copied]')) delete item.dataset.copied; }, 1200);
        }).catch(() => {});
        return;
      }
      if (button.dataset.chatTerminalView !== undefined) { setMode(id, 'terminal'); context.save(); render(); context.focusTerminal(id); }
      if (button.dataset.chatRetry) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatRetry); if (item) retry(id, item); }
      if (button.dataset.chatSignin) { api.openExternal?.(button.dataset.chatSignin)?.catch?.(error => context.report(String(error.message || error), id)); return; }
      if (button.dataset.chatCodeSend !== undefined) { const input = node.querySelector('[data-chat-code-input]'); if (input) sendCode(id, input); return; }
      if (button.dataset.chatKey) { const key = { Enter: '\r', Esc: '\x1b' }[button.dataset.chatKey] || button.dataset.chatKey; if (/^(?:[1-9]|\r|\x1b)$/u.test(key)) api.terminalWrite?.(id, key, { deliveryId: `chat-key:${crypto.randomUUID()}` })?.catch?.(error => context.report(String(error.message || error), id)); setTimeout(() => renderPane(id), 500); return; }
      if (button.dataset.chatClear) { clearBox(id).then(() => flush(id)); return; }
      if (button.dataset.chatChoice) { button.disabled = true; answerChoice(id, button.dataset.chatFingerprint, button.dataset.chatChoice); return; }
      if (button.dataset.chatHook) {
        const held = hookQuestions.find(item => item.key === button.dataset.chatHook), question = held?.questions[Number(button.dataset.chatHookQ)];
        if (!question) return;
        const picks = hookPicks.get(held.key) || {}, set = picks[question.question] || new Set(), label = button.dataset.chatHookLabel;
        if (question.multiSelect) { if (set.has(label)) set.delete(label); else set.add(label); }
        else { set.clear(); set.add(label); }
        picks[question.question] = set; hookPicks.set(held.key, picks);
        // One question with one answer goes as soon as it is picked.
        if (held.questions.length === 1 && !question.multiSelect) answerHeld(id, held.key); else renderPane(id);
        return;
      }
      if (button.dataset.chatHookSend) { answerHeld(id, button.dataset.chatHookSend); return; }
      if (button.dataset.chatUnsend) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatUnsend); if (item?.state === 'sent') cancelSent(id, item); return; }
      if (button.dataset.chatStopsend) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatStopsend); if (item?.state === 'sent') stop(id, item); return; }
      if (button.dataset.chatForce) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatForce); if (item?.state === 'queued') { item.interrupt = true; renderPane(id); flush(id); } }
      // Cancelling a waiting message puts it back in the composer to edit or send later.
      if (button.dataset.chatDiscard) {
        const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatDiscard);
        leaveBubble(id, item);
        queues.set(id, (queues.get(id) || []).filter(entry => entry.id !== button.dataset.chatDiscard));
        if (item?.text) restoreDraft(node.querySelector('.wb-chat-composer textarea'), item.text);
        renderPane(id);
      }
    });
    node.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && event.target.matches?.('[data-chat-code-input]')) { event.preventDefault(); sendCode(id, event.target); }
    });
    // Where the reader is: at the latest message (pinned) or at the rows on screen (held).
    // Only the reader's own scrolling moves it. A hidden or parked log reads as
    // scrolled to the top, and a resize or re-wrap moves scrollTop without the
    // reader; those are put back from the kept place instead.
    const log = node.querySelector('.wb-chat-log');
    // A gesture counts only for the showing of the log it was made in: showing the
    // log again (a panel switch, the chat toggle) resets its position, and that
    // reset must not be read as the reader's scroll.
    let touchedAt = 0, touchedShow = '';
    // The reader's own scroll or press ends a held row's place (a new press sets its own).
    const touched = () => { endLayoutMotion(node); handsOn.set(node, performance.now()); touchedAt = performance.now(); touchedShow = node.dataset.show || ''; anchors.delete(node); };
    for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) log.addEventListener(type, touched, { passive: true });
    // Held down (dragging the scroll bar, selecting): the hand is on the log until it lets go.
    log.addEventListener('pointerdown', () => { handsOn.set(node, Infinity); });
    log.addEventListener('scroll', () => {
      // A scroll while hidden is the lost position, never the reader.
      if (!log.clientHeight) { touchedAt = 0; return; }
      if (performance.now() - touchedAt > 1000 || touchedShow !== (node.dataset.show || '')) { keepPlace(node); return; }
      const fromBottom = log.scrollHeight - log.clientHeight - log.scrollTop;
      node.dataset.pinned = String(fromBottom < 48);
      node.dataset.fromBottom = String(Math.max(0, fromBottom));
      if (fromBottom < 48) held.delete(node); else holdRows(node);
      // Near the top: the earlier rows come in above, and the view stays where it is.
      if (log.scrollTop < 160 && views.get(id)?.history?.older) loadOlder(id);
    }, { passive: true });
    // A pane shown again, resized, or re-wrapped goes back to the reader's place.
    // Shown again after being hidden: the reader's last gesture is over, so the
    // position reset that comes with showing it is not taken as their scroll.
    let shownHeight = log.clientHeight;
    const watcher = new ResizeObserver(() => {
      if (!shownHeight !== !log.clientHeight) newShow(node);
      shownHeight = log.clientHeight;
      keepPlace(node);
    });
    watcher.observe(log);
    watchers.set(id, watcher);
    nodes.set(id, node);
    return node;
  }
  const drawnRows = new WeakMap();  // row element -> the HTML it was drawn from
  const anchors = new WeakMap();    // chat node -> { key, top, at } of the row just opened or closed
  const ANCHOR_MS = 4000;
  function newShow(node) { node.dataset.show = String(Number(node.dataset.show || 0) + 1); shownAt.set(node, performance.now()); }
  // Where a reader higher up is: the rows on screen and how far each is from the top of
  // the log. The first one still there keeps its distance, so nothing that comes or
  // changes under it, or above it, moves the text being read. (A distance from the
  // bottom alone moved it up by the height of every new message.)
  const held = new WeakMap();       // chat node -> { width, rows: [{ key, top, height }] }
  function rowElements(node) {
    const id = [...nodes].find(([, item]) => item === node)?.[0], view = views.get(id), list = [];
    const children = [...node.querySelector('.wb-chat-log').firstElementChild?.children || []];
    const boxes = children.filter(item => item.matches('.wb-chat-turn, .wb-chat-divider'));
    (view && !view.error ? drawnTurns.get(id) || [] : []).forEach((turn, index) => {
      const box = boxes[index];
      if (!box) return;
      // Its rows are looked up only for the turns asked about.
      list.push({ box, rows: () => {
        if (turn.divider) return [[turn.divider.id, box]];
        const own = turn.user ? [[turn.user.id, box.firstElementChild]] : [], steps = box.querySelector(':scope > .wb-chat-ai > .wb-chat-ai-bubble')?.children;
        stepsOf(turn.rows).forEach((step, at) => {
          const item = steps?.[at], rail = step.length > 1 ? item?.querySelector(':scope > .wb-chat-rail') : null;
          own.push([step[0].id, item]);
          if (rail) step.forEach((row, inner) => { if (inner) own.push([row.id, rail.children[inner]]); });
        });
        return own.filter(([, item]) => item);
      }, has: key => turn.divider?.id === key || turn.user?.id === key || turn.rows.some(row => row.id === key) });
    });
    const waiting = children.filter(item => item.classList.contains('is-pending'));
    const mine = queues.get(id) || [];
    mine.forEach((item, index) => { const box = waiting[waiting.length - mine.length + index]; if (box) list.push({ box, rows: () => [[item, box]], has: key => key === item }); });
    return list;
  }
  function holdRows(node, keep = null) {
    const log = node.querySelector('.wb-chat-log'), area = log.getBoundingClientRect(), rows = [];
    let after = 0;
    for (const turn of rowElements(node)) {
      if (turn.box.getBoundingClientRect().bottom <= area.top) continue;
      for (const [key, item] of turn.rows()) {
        const rect = item.getBoundingClientRect();
        // Those on screen (a sliver of one is not what is being read), and a few under it in case none of them stays.
        if (rect.bottom <= area.top + 12 || rect.top >= area.bottom && ++after > 3) continue;
        rows.push({ key, top: rect.top - area.top, height: rect.height });
      }
      if (after > 3) break;
    }
    // The place asked for, not the pixel the browser rounded it to: it would drift.
    const same = keep && rows.find(row => row.key === keep.key);
    if (same) same.top = keep.top;
    if (rows.length) held.set(node, { width: log.clientWidth, rows });
  }
  function holdPlace(node, log) {
    const place = held.get(node), now = place ? rowElements(node) : [], area = log.getBoundingClientRect();
    for (const row of place?.rows || []) {
      const item = now.find(turn => turn.has(row.key))?.rows().find(([key]) => key === row.key)?.[1];
      if (!item) continue;
      const rect = item.getBoundingClientRect();
      // Wrapped to another width, a long row is held at the same part of it.
      const top = row.top < 0 && place.width !== log.clientWidth && row.height ? row.top * rect.height / row.height : row.top;
      const moved = rect.top - area.top - top;
      if (Math.abs(moved) >= .5) log.scrollTop += moved;
      return row;
    }
    return null;
  }
  // `drawn`: the rows were written again, so the ones to hold are looked up again.
  function keepPlace(node, drawn = false) {
    const log = node.querySelector('.wb-chat-log');
    if (!log?.clientHeight) return;
    // A row just opened or closed (an earlier-conversation summary, a tool row
    // whose whole text arrives a moment later) keeps its place on screen. The
    // distance from the bottom alone moved it by the height it gained or lost.
    const anchor = anchors.get(node);
    if (anchor && Date.now() - anchor.at > ANCHOR_MS) anchors.delete(node);
    else if (anchor) {
      const row = [...log.querySelectorAll('[data-chat-toggle]')].find(item => item.dataset.chatToggle === anchor.key);
      if (row) {
        const moved = row.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.top;
        if (Math.abs(moved) >= 1) log.scrollTop += moved;
        const fromBottom = log.scrollHeight - log.clientHeight - log.scrollTop;
        node.dataset.pinned = String(fromBottom < 48);
        node.dataset.fromBottom = String(Math.max(0, fromBottom));
        if (node.dataset.pinned === 'false') holdRows(node);
        return;
      }
    }
    if (node.dataset.pinned === 'false') {
      const row = holdPlace(node, log);
      if (row) { if (drawn && held.get(node).width === log.clientWidth) holdRows(node, row); return; }
    }
    // At the latest message, or a conversation with none of those rows.
    const end = log.scrollHeight - log.clientHeight;
    const top = node.dataset.pinned !== 'false' ? end : Math.max(0, end - Number(node.dataset.fromBottom || 0));
    if (Math.abs(log.scrollTop - top) >= 1) log.scrollTop = top;
  }

  // Usage above the composer: this conversation's context (from its own log) and the
  // account's 5-hour and weekly limits (Claude: the account's usage, read at most once
  // a minute; Codex: the limits its own log last recorded).
  let account = null, accountAt = 0, accountLoading = false;
  function refreshAccount() {
    if (accountLoading || Date.now() - accountAt < 60000 || typeof api.providerUsage !== 'function') return;
    accountLoading = true;
    Promise.resolve(api.providerUsage()).then(result => { account = result || null; }).catch(() => {})
      .finally(() => { accountLoading = false; accountAt = Date.now(); for (const id of nodes.keys()) renderUsage(id); });
  }
  function resetText(at) {
    const left = Date.parse(at) - Date.now();
    if (!Number.isFinite(left) || left <= 0) return '';
    const minutes = Math.ceil(left / 60000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
    if (days >= 1) return t('{days}일 뒤 초기화').replace('{days}', String(days));
    if (hours >= 1) return t('{hours}시간 {minutes}분 뒤 초기화').replace('{hours}', String(hours)).replace('{minutes}', String(minutes % 60));
    return t('{minutes}분 뒤 초기화').replace('{minutes}', String(minutes));
  }
  // One gauge per measure: its share used, amber from 70%, red from 90%.
  function usageGauges(id) {
    const m = member(id), activity = m?.activity || {};
    const gauges = [];
    // A new or just-compacted conversation has no size until its next reply: the gauge waits with "–".
    if (activity.context && Number.isFinite(Number(activity.context.percent))) gauges.push({ label: t('컨텍스트'), percent: Number(activity.context.percent), title: `${t('컨텍스트')} ${Math.round(Number(activity.context.percent))}%` });
    else if (m && PROVIDERS.includes(m.provider)) gauges.push({ label: t('컨텍스트'), percent: null, title: t('다음 답이 오면 컨텍스트 크기를 보여 줘요') });
    const limits = m?.provider === 'codex' ? activity.limits || account?.providers?.codex : m?.provider === 'claude' ? account?.providers?.claude : null;
    if (limits && limits.available !== false) {
      // Values that could not be refreshed (the account endpoint was busy) stay, with their age.
      const age = limits.stale && Date.parse(limits.updatedAt) ? Math.max(1, Math.round((Date.now() - Date.parse(limits.updatedAt)) / 60000)) : 0;
      const note = age ? ` · ${t('{minutes}분 전 값').replace('{minutes}', String(age))}` : '';
      for (const [label, value] of [['5시간', limits.shortWindow], ['주간', limits.weekly]]) {
        if (!value || !Number.isFinite(Number(value.usedPercent))) continue;
        const passed = value.resetsAt && Date.parse(value.resetsAt) <= Date.now();
        // When the limit starts over is shown beside its percent, not only on hover.
        gauges.push({ label: t(label), percent: passed ? 0 : Number(value.usedPercent), title: limitText(label, value) + note, stale: Boolean(age), reset: passed ? '' : resetText(value.resetsAt), kind: label === '5시간' ? 'short' : 'weekly' });
      }
    }
    return gauges.map(gauge => ({ ...gauge, percent: gauge.percent === null ? null : Math.max(0, Math.min(100, Math.round(gauge.percent))) }));
  }
  function limitText(label, value) {
    if (!value || !Number.isFinite(Number(value.usedPercent))) return '';
    // A window whose reset time has passed starts over.
    const passed = value.resetsAt && Date.parse(value.resetsAt) <= Date.now();
    const reset = passed ? '' : resetText(value.resetsAt);
    return `${t(label)} ${passed ? 0 : Math.round(Number(value.usedPercent))}%${reset ? ` (${reset})` : ''}`;
  }
  function usageText(id) {
    const m = member(id), activity = m?.activity || {};
    const parts = [];
    if (activity.context && Number.isFinite(Number(activity.context.percent))) parts.push(`${t('컨텍스트')} ${Math.round(Number(activity.context.percent))}%`);
    const limits = m?.provider === 'codex' ? activity.limits || account?.providers?.codex : m?.provider === 'claude' ? account?.providers?.claude : null;
    if (limits && limits.available !== false) {
      const short = limitText('5시간', limits.shortWindow), weekly = limitText('주간', limits.weekly);
      if (short) parts.push(short);
      if (weekly) parts.push(weekly);
    }
    return parts.join(' · ');
  }
  function renderUsage(id) {
    const node = nodes.get(id), line = node?.querySelector('.wb-chat-usage');
    if (!line || node.hidden) return;
    const text = usageText(id), gauges = usageGauges(id);
    line.hidden = !gauges.length;
    const html = gauges.map(gauge => `<span class="wb-gauge" data-level="${gauge.percent === null ? 'none' : gauge.percent >= 90 ? 'high' : gauge.percent >= 70 ? 'warn' : 'ok'}"${gauge.stale ? ' data-stale="true"' : ''} title="${esc(gauge.title)}"><span class="wb-gauge-label">${esc(gauge.label)}</span><span class="wb-gauge-bar" aria-hidden="true"><i style="width:${gauge.percent || 0}%"></i></span><b>${gauge.percent === null ? '–' : `${gauge.percent}%`}</b>${gauge.reset ? `<span class="wb-gauge-reset" data-reset="${gauge.kind}">${esc(gauge.reset)}</span>` : ''}</span>`).join('');
    if (line.dataset.html !== html) {
      const old = [...line.querySelectorAll('.wb-gauge')].map(gauge => gauge.querySelector('b').textContent);
      writeBox(line, html);
      const now = line.querySelectorAll('.wb-gauge b');
      if (now.length === old.length) now.forEach((item, index) => { if (old[index] !== '–') window.WhiteboxMotion?.value(item, old[index]); });
      line.dataset.html = html; }
    line.dataset.text = text;
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', `${t('이 대화가 쓰는 컨텍스트와 계정의 사용 한도')}: ${text}`);
  }

  // Only the rows whose HTML changed are put back. While the AI works the log
  // changes about once a second; replacing all of it dropped a selection in the
  // rows above, so text being copied there came out empty.
  function patchLog(log, html) {
    const next = document.createElement('div');
    next.className = 'wb-chat-column'; next.innerHTML = html;
    const fresh = [...next.children], column = log.firstElementChild;
    for (const row of fresh) drawnRows.set(row, row.outerHTML);
    // Loose text between rows cannot be matched row by row: draw it all again.
    if (!column?.classList.contains('wb-chat-column') || next.childNodes.length !== fresh.length) { log.replaceChildren(next); return next; }
    const old = [...column.children];
    fresh.forEach((row, index) => {
      const current = old[index];
      if (current && drawnRows.get(current) === drawnRows.get(row)) return;
      if (current) current.replaceWith(row); else column.append(row);
    });
    for (const row of old.slice(fresh.length)) row.remove();
    return column;
  }

  function renderPane(id) {
    const node = nodes.get(id);
    if (!node || node.hidden) return;
    const log = node.querySelector('.wb-chat-log'), html = logHtml(id);
    const from = node.dataset.pinned !== 'false' && !anchors.has(node) && log.clientHeight ? log.scrollTop : null, heights = openHeights(node), gliding = stages.get(node)?.moving.get('glide')?.at('translate') || 0;
    let pictured = true;
    if (node.dataset.html !== html) {
      if (!node.dataset.html) node.dataset.pinned = 'true';
      const watcher = watchers.get(id), old = log.firstElementChild;
      const gone = partings(node, html);
      const column = patchLog(log, html); node.dataset.html = html;
      if (gone.has('row')) pictured = gone.get('row');
      markCopied(id, node);
      // The content's own height (fonts, opened rows, re-wrap) keeps the place too.
      if (column !== old) { if (old) watcher?.unobserve(old); watcher?.observe(column); }
      keepPlace(node, true);
    }
    const stopButton = node.querySelector('.wb-chat-stop'), busy = working(id), stopShown = busy && stopButton.hidden;
    if (!busy && !stopButton.hidden && stages.get(node)?.show === showOf(id, node)) window.WhiteboxMotion?.leave(stopButton);
    stopButton.hidden = !busy;
    renderModel(id, node);
    suggest(id);
    const card = renderQuestion(id, node);
    refreshAccount(); renderUsage(id);
    if (card) keepPlace(node);
    // Everything above is the finished picture; this only shows what changed in it.
    try { showChanges(id, node, { stopShown, card, heights, shift: from === null ? 0 : log.scrollTop - from, gliding, pictured }); } catch { /* the page is already right */ }
  }
  // A redraw in the moment after a copy keeps its mark.
  function markCopied(id, node) {
    const mark = copied.get(node);
    if (mark && copies.get(id)?.[Number(mark.index)] === mark.text) node.querySelector(`[data-chat-copy="${mark.index}"]`)?.setAttribute('data-copied', 'true');
  }
  // Writes markup into a box that keeps its elements when only words or attributes
  // changed, so colours and bars go from one state to the next and the keyboard
  // focus stays on what was pressed. Another shape is written as a whole.
  function writeBox(box, html) {
    const next = document.createElement('div');
    next.innerHTML = html;
    const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.childNodes.length === b.childNodes.length && [...a.childNodes].every((item, index) => alike(item, b.childNodes[index]));
    if (!box.childNodes.length || !alike(box, next)) { box.innerHTML = html; return; }
    const take = (a, b) => {
      if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
      for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
      for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
      a.childNodes.forEach((item, index) => take(item, b.childNodes[index]));
    };
    box.childNodes.forEach((item, index) => take(item, next.childNodes[index]));
  }

  // ---- Motion (docs/MOTION.md, CHAT rows) ----
  // The log is written again on every change, so what is new is read from the
  // conversation, never from its elements. The log gets its final layout and scroll
  // place first; a move plays on top of it. The column clips what travels past its
  // end (styles-terminal-chat.css), so no move makes the log longer.
  const showOf = (id, node) => `${session(id)?.creationId || ''} ${node.dataset.show || ''}`;
  // What the next drawing no longer has leaves a picture: taken before it is written.
  // Says for the row being closed whether there is one.
  function partings(node, html) {
    const M = window.WhiteboxMotion, stage = stages.get(node), log = node.querySelector('.wb-chat-log'), key = pressed.get(node), gone = new Map();
    if (!M || !stage) return gone;
    const child = name => [...log.firstElementChild?.children || []].find(item => item.classList.contains(name));
    for (const name of ['wb-chat-working', 'wb-chat-background']) if (stage.marks.has(name) && !html.includes(`class="${name}"`)) M.leave(child(name));
    if (stage.notice && !stage.loading && !html.includes('class="wb-chat-empty"')) M.leave(child('wb-chat-empty'));
    const head = key && [...log.querySelectorAll('[data-chat-toggle]')].find(item => item.dataset.chatToggle === key);
    if (head?.getAttribute('aria-expanded') === 'true') gone.set('row', Boolean(M.leave(pieces([...head.parentElement.children].filter(item => item !== head), log.getBoundingClientRect()))));
    return gone;
  }
  // The parts of something big that are on screen: one picture holds 200 elements at most.
  function pieces(list, area) {
    return list.flatMap(item => {
      const rect = item.getBoundingClientRect();
      if (rect.bottom <= area.top || rect.top >= area.bottom) return [];
      return item.childElementCount && item.querySelectorAll('*').length > 150 ? pieces([...item.children], area) : [item];
    });
  }
  function leaveBubble(id, item) {
    const at = (queues.get(id) || []).indexOf(item), node = nodes.get(id), waiting = [...node?.querySelector('.wb-chat-log').firstElementChild?.children || []].filter(box => box.classList.contains('is-pending'));
    if (at >= 0) window.WhiteboxMotion?.leave(waiting[waiting.length - queues.get(id).length + at]);
  }
  const GLIDE = 160; // the longest way the conversation is seen moving up
  function showChanges(id, node, { stopShown, card, heights, shift, gliding, pictured }) {
    const M = window.WhiteboxMotion, log = node.querySelector('.wb-chat-log'), column = log.firstElementChild;
    if (!M || !column) return;
    const view = views.get(id), show = showOf(id, node);
    let stage = stages.get(node);
    // Another showing of the log is another picture: nothing in it has just happened.
    const same = stage?.show === show;
    if (!same) {
      for (const entry of stage?.moving.values() || []) entry.stop();
      stage = { show, arrivals: M.arrivals(), moving: new Map(), known: false, seenAt: 0, empty: false, notice: '', held: [], words: new Map(), marks: new Set(), details: new Map(), ids: new Set(), feet: new Set(), jobs: new Set(), states: new Map() };
      stages.set(node, stage);
    }
    if (stopShown && same) M.enter(node.querySelector('.wb-chat-stop'), { from: 'none' });
    const redrawn = stage.column !== column || stage.html !== node.dataset.html;
    Object.assign(stage, { column, html: node.dataset.html });
    // What was read before this showing is the past, and so is the first read after it.
    const current = Boolean(view?.revision && !view.error && readAt.get(id) > shownAt.get(node)), before = stage.known;
    if (same && !redrawn && before === current && !card) return;

    const turns = view && !view.error ? drawnTurns.get(id) || [] : [];
    const waiting = waitingElsewhere(id, view).map(row => ({ key: `${row.timestamp}\n${row.text}`, text: row.text }));
    const sent = (queues.get(id) || []).map(item => ({ key: item, text: item.text })), pending = [...waiting, ...sent];
    const place = placeRows(column, turns, pending.map(item => item.key));
    // A row written again while it fades goes on from where it was.
    for (const [name, entry] of stage.moving) if (!entry.goOn(place)) stage.moving.delete(name);
    const start = (name, find, play = item => M.enter(item, { from: 'none' }), together = false) => { stage.moving.get(name)?.stop(); const entry = motionOf(find, play, together); if (entry.start(place)) stage.moving.set(name, entry); };
    // Something new at the end: at the bottom of a full log the conversation glides up
    // to make room and the new row fades in with it; in a short one the row rises.
    let news = false;
    const slides = same && Math.abs(shift) >= 1;
    const arrive = (name, find) => { news = true; start(name, find, item => M.enter(item, { from: slides ? 'none' : 'below' })); };

    // A message keeps its text while it goes from this chat's list to the AI's own
    // list and into the conversation: it has arrived once.
    const users = turns.filter(turn => turn.user).map(turn => ({ key: turn.user.id, text: turn.user.text }));
    const held = [...pending, ...users], keys = new Set(held.map(item => item.key));
    const left = stage.held.filter(item => !keys.has(item.key)), had = new Set(stage.held.map(item => item.key));
    const moved = text => { const at = left.findIndex(item => chatRender.sameMessage(item.text, text)); if (at >= 0) left.splice(at, 1); return at >= 0; };
    for (const { key, text } of waiting) if (before && !had.has(key) && !moved(text)) arrive(key, where => [where.pending(key)]);
    for (const { key } of sent) {
      if (same && !greeted.has(key)) arrive(key, where => [where.pending(key)]);
      greeted.add(key);
    }
    // A bubble that stops waiting (it failed, or the conversation shows it) becomes solid.
    const solid = item => M.play(item, [{ opacity: .75 }, { opacity: 1 }]);
    const states = new Map((queues.get(id) || []).map(item => [item, item.state]));
    for (const [item, state] of states) if (state === 'failed' && stage.states.has(item) && stage.states.get(item) !== 'failed') start(`solid:${item.id}`, where => [where.pending(item)?.firstElementChild], solid);
    stage.states = states;
    stage.held = held;

    // Rows of the conversation.
    if (current) {
      const rows = turns.flatMap(turn => turn.divider ? [turn.divider] : [...turn.user ? [turn.user] : [], ...turn.rows]);
      const arrived = new Set(stage.arrivals(show, rows.map(row => row.id)));
      // An old conversation just resumed also puts its rows at the end: they are the past.
      for (const row of rows) {
        const at = Date.parse(row.timestamp);
        if (at < stage.seenAt - 60000 || stage.empty && !at) arrived.delete(row.id);
      }
      Object.assign(stage, { seenAt: Date.now(), empty: !rows.length });
      for (const turn of turns) {
        const top = turn.divider || turn.user;
        if (top && arrived.has(top.id)) {
          if (turn.user && moved(turn.user.text)) start(`row:${top.id}`, where => [where.row(top.id)?.querySelector('.wb-chat-bubble')], solid);
          else arrive(`row:${top.id}`, where => [where.row(top.id)]);
        }
        // The AI's bubble comes with its first row; a tool that joins a closed row is no arrival.
        if (turn.rows.length && arrived.has(turn.rows[0].id)) { arrive(`row:${turn.rows[0].id}`, where => [where.row(turn.rows[0].id)]); continue; }
        for (const step of stepsOf(turn.rows)) {
          const fresh = step.filter(row => arrived.has(row.id));
          for (const row of fresh[0] === step[0] ? fresh.slice(0, 1) : fresh) arrive(`row:${row.id}`, where => [where.row(row.id)]);
        }
      }
      // Earlier rows read back come in above a reader who stays where they were.
      const ids = rows.map(row => row.id), known = ids.findIndex(row => stage.ids.has(row)), above = new Set(before && known > 0 ? ids.slice(0, known) : []);
      if (above.size) start('older', where => [where.child('wb-chat-more'), ...turns.flatMap((turn, index) => {
        const own = [turn.divider || turn.user, ...turn.rows].filter(Boolean);
        return own.every(row => above.has(row.id)) ? [where.turn(index)] : own.filter(row => above.has(row.id)).map(row => where.row(row.id)).filter(item => !item?.matches('.wb-chat-ai'));
      })]);
      // The end of a turn puts the copy button and the time under an answer already there.
      const feet = new Set(turns.flatMap((turn, index) => turn.rows.length && place.foot(index) ? [turn.rows[0].id] : []));
      if (before) turns.forEach((turn, index) => { const first = turn.rows[0]?.id; if (feet.has(first) && !stage.feet.has(first) && stage.ids.has(first)) start(`foot:${first}`, where => [where.foot(index)]); });
      Object.assign(stage, { ids: new Set(ids), feet });
    }
    stage.known = current;

    // The lines under it, and the words that stand in for a log.
    const marks = new Set(['wb-chat-working', 'wb-chat-background'].filter(name => place.child(name)));
    for (const name of marks) if (before && !stage.marks.has(name)) arrive(name, where => [where.child(name)]);
    // One more thing running in the background: its line in the card.
    const jobs = (member(id)?.activity?.background?.items || []).map(item => `${item?.kind} ${item?.label} ${item?.startedAt}`);
    if (before && stage.marks.has('wb-chat-background')) jobs.forEach((name, index) => { if (!stage.jobs.has(name)) start(`job:${name}`, where => [where.child('wb-chat-background')?.querySelectorAll('li')[index]]); });
    stage.jobs = new Set(jobs);
    stage.marks = marks;
    const notice = place.child('wb-chat-empty')?.textContent || '';
    if (same && notice && notice !== stage.notice) start('notice', where => [where.child('wb-chat-empty')]);
    // The log in place of "loading": one picture, not its rows.
    if (same && !notice && stage.loading) start('log', () => [column]);
    Object.assign(stage, { notice, loading: !view });

    // Counts and short status words that are other ones now. Never the seconds.
    const words = new Map();
    for (const row of column.querySelectorAll('[data-chat-toggle^="group:"]')) words.set(row.dataset.chatToggle, { text: row.querySelector('.wb-chat-badge-label').textContent, find: where => where.toggle(row.dataset.chatToggle)?.querySelector('.wb-chat-badge-label') });
    for (const { key: item } of pending) { const status = place.pending(item)?.querySelector('.wb-chat-status'); if (status) words.set(item, { text: status.textContent, find: where => where.pending(item)?.querySelector('.wb-chat-status') }); }
    const doing = place.child('wb-chat-working')?.querySelector('.wb-chat-working-doing');
    if (doing) words.set('doing', { text: doing.textContent, find: where => where.child('wb-chat-working')?.querySelector('.wb-chat-working-doing') });
    if (before) for (const [name, { text, find }] of words) {
      const old = stage.words.get(name)?.text;
      // Not in a bubble that is itself just arriving.
      if (old && old !== text && !stage.moving.has(name)) start(`word:${typeof name === 'string' ? name : name.id}`, where => [find(where)], item => M.value(item, old));
    }
    stage.words = words;

    // A row the person opened or closed, and the result that came in while it was open.
    // The row itself is held in place (keepPlace), so only what is under it moves.
    const key = pressed.get(node);
    pressed.delete(node);
    if (key) {
      const open = place.toggle(key)?.getAttribute('aria-expanded') === 'true', was = heights.get(key) || 0;
      stage.moving.get(`grow:${key}`)?.stop(); stage.moving.delete(`grow:${key}`);
      // Without a picture of what closes there is nothing to see in its room: it is given back at once.
      if (!open && !pictured) { stage.moving.get(`size:${key}`)?.stop(); stage.moving.delete(`size:${key}`); }
      if (open || pictured) start(`size:${key}`, where => [where.toggle(key)?.parentElement], item => room(M, item, was));
      if (open) start(`open:${key}`, where => where.body(key).flatMap(item => (item.matches('.wb-chat-rail') ? [...item.children] : [item])), items => M.stagger(items, { from: 'none' }), true);
      else { stage.moving.get(`open:${key}`)?.stop(); stage.moving.delete(`open:${key}`); }
      start(`turn:${key}`, where => [where.toggle(key)?.querySelector('.wb-chat-badge-chevron')], item => M.play(item, [{ rotate: open ? '-90deg' : '90deg' }, { rotate: '0deg' }], { duration: 'fast' }));
    }
    const details = new Map();
    for (const row of column.querySelectorAll('[data-chat-toggle^="tool:"][aria-expanded=true]')) {
      const name = row.dataset.chatToggle;
      details.set(name, chatRender.details.get(`${id}\n${name.slice(5)}`)?.state || '');
    }
    for (const [name, state] of details) {
      if (state !== 'done' || stage.details.get(name) !== 'loading' || stage.moving.has(`open:${name}`)) continue;
      const was = heights.get(name) || 0;
      start(`grow:${name}`, where => [where.toggle(name)?.parentElement], item => room(M, item, was));
      start(`result:${name}`, where => where.body(name).filter(item => !item.matches('.wb-chat-tool-detail:not(.is-output)')));
    }
    stage.details = details;
    // Not under a hand on the log, nor while text in it is selected or being selected.
    const chosen = window.getSelection?.(), busyHand = performance.now() - (handsOn.get(node) || -1000) < 400 || chosen && !chosen.isCollapsed && log.contains(chosen.anchorNode);
    if (slides && (news || card) && !busyHand) glide(M, stage, log, shift + gliding);
    M.keepBeat(column);
  }
  // The room the rows that open take now, before a redraw: also in the middle of opening.
  function openHeights(node) {
    const key = pressed.get(node), rows = new Map(), moving = stages.get(node)?.moving;
    for (const row of node.querySelectorAll('.wb-chat-log [data-chat-toggle]')) {
      const name = row.dataset.chatToggle;
      if (name !== key && row.getAttribute('aria-expanded') !== 'true') continue;
      rows.set(name, row.parentElement.offsetHeight + (moving?.get(`size:${name}`)?.at('marginBottom') || moving?.get(`grow:${name}`)?.at('marginBottom') || 0));
    }
    return rows;
  }
  // The room a row takes goes from `was` to what it has now. A margin does it, because
  // together with the margins around it it ends exactly at the finished layout (M.height
  // would jump at its end by the margin that a closed box keeps inside), and says midway
  // how much is still to come.
  function room(M, item, was) {
    const by = item.offsetHeight - was, end = parseFloat(getComputedStyle(item).marginBottom) || 0;
    if (Math.abs(by) < 1) return null;
    const margin = [{ marginBottom: `${end - by}px` }, { marginBottom: `${end}px` }];
    return M.play(item, by > 0 ? [{ ...margin[0], clipPath: `inset(0 0 ${by}px 0)` }, { ...margin[1], clipPath: 'inset(0 0 0px 0)' }] : margin);
  }
  // The rows on screen come from where they were before the log scrolled on.
  function glide(M, stage, log, shift) {
    const by = Math.max(-GLIDE, Math.min(GLIDE, shift));
    stage.moving.get('glide')?.stop();
    const entry = motionOf(() => {
      const top = log.getBoundingClientRect().top - Math.abs(by), rows = [];
      for (let row = log.firstElementChild?.lastElementChild; row; row = row.previousElementSibling) { rows.push(row); if (row.getBoundingClientRect().top < top) break; }
      return rows;
    }, item => M.play(item, [{ translate: `0px ${by}px` }, { translate: '0px 0px' }]));
    if (entry.start()) stage.moving.set('glide', entry);
  }
  // The person scrolls, presses or uses the keys: what changes the log's layout or
  // carries it along is over at once, so nothing moves under their hand.
  function endLayoutMotion(node) {
    const stage = stages.get(node);
    if (!stage?.moving.size) return;
    let ended = false;
    for (const [name, entry] of stage.moving) if (/^(?:glide$|size:|grow:)/u.test(name)) { entry.stop(); stage.moving.delete(name); ended = true; }
    if (ended) keepPlace(node);
  }
  // Elements to move, found again after each redraw. `start` and `goOn` say whether anything moves.
  function motionOf(find, play, together = false) {
    let running = [];
    const begin = (place, at = 0) => {
      const items = find(place).filter(item => item?.getClientRects().length), list = together ? play(items) : items.map(play);
      running = items.map((item, index) => ({ item, animation: list[index] })).filter(entry => entry.animation);
      if (at) for (const { animation } of running) animation.currentTime = at;
      return running.length > 0;
    };
    return {
      start: begin,
      stop() { for (const { animation } of running) animation.cancel(); },
      // How far `name` (a length) of the first of them still is from its end.
      at(name) {
        const { item, animation } = running[0] || {};
        if (animation?.playState !== 'running' || !item.isConnected) return 0;
        const value = text => parseFloat(String(text).split(' ').at(-1)) || 0;
        return value(getComputedStyle(item)[name]) - value(animation.effect.getKeyframes().at(-1)[name]);
      },
      goOn(place) {
        const going = running.filter(entry => entry.animation.playState === 'running');
        if (!going.length || going.every(entry => entry.item.isConnected)) return going.length > 0;
        const at = going[0].animation.currentTime;
        this.stop();
        return begin(place, at);
      },
    };
  }
  // Which element of the log shows what, without marks in its markup.
  function placeRows(column, turns, pending) {
    let rows = null;
    const child = name => [...column.children].find(item => item.classList.contains(name)) || null;
    const toggleRow = key => [...column.querySelectorAll('[data-chat-toggle]')].find(item => item.dataset.chatToggle === key) || null;
    let list = null;
    const boxes = () => list ||= [...column.children].filter(item => item.matches('.wb-chat-turn, .wb-chat-divider'));
    function find() {
      rows = new Map();
      turns.forEach((turn, index) => {
        const box = boxes()[index];
        if (turn.divider) { rows.set(turn.divider.id, box); return; }
        if (turn.user) rows.set(turn.user.id, box?.firstElementChild);
        const ai = box?.querySelector(':scope > .wb-chat-ai'), bubble = ai?.querySelector(':scope > .wb-chat-ai-bubble');
        stepsOf(turn.rows).forEach((step, at) => {
          const item = bubble?.children[at], rail = step.length > 1 ? item?.querySelector(':scope > .wb-chat-rail') : null;
          step.forEach((row, inner) => rows.set(row.id, inner ? rail?.children[inner] : at ? item : ai));
        });
      });
    }
    return {
      child, toggle: toggleRow,
      turn: index => boxes()[index] || null,
      foot: index => boxes()[index]?.querySelector(':scope > .wb-chat-ai > .wb-chat-ai-bubble > .wb-chat-footer') || null,
      row(id) { if (!rows) find(); return rows.get(id) || null; },
      pending: key => [...column.children].filter(item => item.classList.contains('is-pending'))[pending.indexOf(key)] || null,
      body: key => { const head = toggleRow(key); return head ? [...head.parentElement.children].filter(item => item !== head) : []; },
    };
  }

  // The AI's question, shown above the composer and answered here: one Whitebox's
  // question hook holds (the popup's question, answered the way the popup does)
  // or a choice drawn in the terminal (Claude's question or permission prompt,
  // Codex's edit approval), answered with its key through the guarded delivery.
  let hookQuestions = [], hookLoading = false;
  const hookPicks = new Map();      // question key -> { [question]: Set of labels }
  function refreshHookQuestions() {
    if (hookLoading || typeof api.hookQuestions !== 'function') return;
    hookLoading = true;
    Promise.resolve(api.hookQuestions()).then(list => { hookQuestions = Array.isArray(list) ? list : []; }).catch(() => {})
      .finally(() => { hookLoading = false; for (const id of nodes.keys()) if (isChat(id)) renderPane(id); });
  }
  function heldQuestion(id) {
    const m = member(id), conversation = m?.activity?.sessionId || m?.activity?.conversationId;
    return conversation ? hookQuestions.find(item => item.provider === m.provider && item.sessionId === conversation) || null : null;
  }
  function terminalQuestion(id) {
    const prompt = window.WhiteboxTerminalPrompts?.detectChatPrompt?.(context.readTerminal(id) || '') || null;
    // A finished sign-in is answered by the app itself (Enter), not shown.
    return prompt?.kind === 'continue' ? null : prompt;
  }
  // Number keys for a screen read as it is: as many as its numbered rows (a
  // question can have more than three options), at least 1-3, at most 1-9.
  function numberKeys(screen) {
    const numbers = String(screen || '').split('\n').map(line => Number(/^\s*(?:[❯›>]\s*)?(\d)\.\s+\S/u.exec(line)?.[1]) || 0);
    return Array.from({ length: Math.min(9, Math.max(3, ...numbers)) }, (_, index) => String(index + 1));
  }
  function renderQuestion(id, node) {
    // What the terminal shows wins: a held question is answered there once its hook let go.
    const box = node.querySelector('.wb-chat-notice'), shown = terminalQuestion(id), held = shown ? null : heldQuestion(id);
    const unread = !held && !shown && member(id)?.activity?.state === 'waiting';
    const wasHidden = box.hidden, hides = !held && !shown && !unread, before = asked.get(node), M = window.WhiteboxMotion;
    if (hides && !wasHidden && before?.show === (node.dataset.show || '')) M?.leave(box);
    box.hidden = hides;
    // Which question it is: a pick, a tick box or a moving screen does not make it another one.
    const show = node.dataset.show || '', last = asked.get(node), flatText = value => flat(value).slice(0, 2000);
    const name = held ? flatText(held.questions.map(question => question.question).join(' '))
      : shown ? flatText(shown.question || shown.title || shown.kind) + (shown.kind === 'choice' ? '' : `\n${flatText(shown.detail)}`) : unread ? 'screen' : '';
    // In place only while it is exactly this question with these answers: a press begun on
    // one question must never end on another, and neither may its focus.
    const exact = held ? `held ${held.key}` : shown ? JSON.stringify([shown.kind, shown.title, shown.question, shown.detail, shown.url, shown.choices.map(choice => [choice.id, choice.label])]) : '';
    asked.set(node, { show, name, exact });
    if (box.hidden) { delete box.dataset.html; return !wasHidden && last?.show === show; }
    const view = `<button type="button" class="wb-chat-q-terminal" data-chat-terminal-view>${esc(t('터미널로 보기'))}</button>`;
    let html;
    if (unread) {
      const lines = String(context.readTerminal(id) || '').replace(/\s+$/u, '').split('\n').slice(-14).join('\n');
      html = `<div class="wb-chat-q-head"><b>${esc(t('AI가 터미널에서 답을 기다려요'))}</b>${view}</div><pre class="wb-chat-q-screen">${esc(lines)}</pre><div class="wb-chat-q-keys">${[...numberKeys(lines), 'Enter', 'Esc'].map(key => `<button type="button" data-chat-key="${key}">${esc(key)}</button>`).join('')}</div>`;
    } else if (held) {
      const picks = hookPicks.get(held.key) || {};
      const single = held.questions.length === 1 && !held.questions[0].multiSelect;
      html = `<div class="wb-chat-q-head"><b>${esc(t('AI가 묻고 있어요'))}</b>${view}</div>${held.questions.map((question, index) => `<div class="wb-chat-q">${question.header ? `<span class="wb-chat-q-chip">${esc(question.header)}</span>` : ''}<p>${esc(question.question)}</p><div class="wb-chat-q-options">${question.options.map(option => `<button type="button" data-chat-hook="${esc(held.key)}" data-chat-hook-q="${index}" data-chat-hook-label="${esc(option.label)}" aria-pressed="${String(Boolean(picks[question.question]?.has(option.label)))}" title="${esc(option.description || '')}"><span>${esc(option.label)}</span>${option.description && option.description !== option.label ? `<small>${esc(option.description)}</small>` : ''}</button>`).join('')}</div></div>`).join('')}${single ? '' : `<div class="wb-chat-q-foot"><button type="button" class="wb-chat-q-submit" data-chat-hook-send="${esc(held.key)}" ${held.questions.every(question => picks[question.question]?.size) ? '' : 'disabled'}>${esc(t('답 보내기'))}</button></div>`}`;
    } else {
      const choices = shown.choices.filter(choice => !choice.free);
      // Claude's own words (account, sign-in, panel) are shown as they are.
      const titleText = { code: '로그인이 필요해요', menu: 'AI가 고르기를 기다려요', panel: 'AI가 터미널에서 답을 기다려요' }[shown.kind];
      const code = shown.kind === 'code' ? `<div class="wb-chat-q">${shown.url ? `<button type="button" class="wb-chat-q-submit" data-chat-signin="${esc(shown.url)}">${esc(t('로그인 페이지 열기'))}</button>` : ''}<p>${esc(t('로그인 페이지가 코드를 주면 여기에 붙여 넣어 주세요.'))}</p><div class="wb-chat-q-code"><input type="password" autocomplete="off" spellcheck="false" aria-label="${esc(t('로그인 코드'))}" data-chat-code-input><button type="button" data-chat-code-send>${esc(t('코드 보내기'))}</button></div></div>` : '';
      html = `<div class="wb-chat-q-head"><b>${esc(titleText ? t(titleText) : shown.kind === 'choice' ? t('AI가 묻고 있어요') : t(shown.title || 'AI가 묻고 있어요'))}</b>${view}</div><div class="wb-chat-q">${shown.title && shown.kind === 'choice' ? `<span class="wb-chat-q-chip">${esc(shown.title)}</span>` : ''}${shown.question ? `<p>${esc(shown.kind === 'codex-edit-approval' ? t(shown.question) : shown.question)}</p>` : ''}${shown.kind === 'choice' && shown.detail ? `<pre class="wb-chat-q-screen">${esc(shown.detail)}</pre>` : ''}${shown.kind === 'choice' ? '' : shown.detail ? `<small class="wb-chat-q-detail">${esc(shown.detail)}</small>` : ''}<div class="wb-chat-q-options">${choices.map(choice => `<button type="button" data-chat-choice="${esc(choice.id)}" data-chat-fingerprint="${esc(shown.fingerprint)}"${typeof choice.checked === 'boolean' ? ` aria-pressed="${choice.checked}"` : ''}${choice.next ? ' class="is-next"' : ''}><span>${esc(choice.next ? t('다음 질문으로') : shown.kind === 'codex-edit-approval' ? t(choice.label) : choice.label)}</span>${choice.description && choice.description !== choice.label ? `<small>${esc(choice.description)}</small>` : ''}</button>`).join('')}</div></div>${code}`;
    }
    if (box.dataset.html !== html) { if (exact && last?.exact === exact) writeBox(box, html); else { if (!wasHidden && last?.show === show && last.name !== name) M?.leave(box.children); box.innerHTML = html; } box.dataset.html = html; }
    if (last?.show !== show || last.name === name) return false;
    if (!last.name) M?.enter(box, { from: 'below' });
    else for (const part of box.children) M?.enter(part, { from: 'none' });
    return true;
  }
  async function answerChoice(id, fingerprint, choiceId) {
    const m = member(id), s = session(id);
    if (!supported(id)) return;
    const respond = () => api.terminalCollaboration({ operation: 'chat-respond', groupId: context.groupId(id), targetId: id, targetCreationId: s.creationId,
      targetProviderPid: m.providerPid, targetProvider: m.provider, fingerprint, choiceId });
    try {
      // Main checks the question on its own copy of the screen, refreshed about
      // once a second, so a click right after a question appears can arrive
      // before main has seen it. Refresh that copy and try once more; main
      // keeps a receipt per question, so an answer never goes in twice.
      try { await respond(); }
      catch { await context.freshSync?.(); await respond(); }
    } catch (error) { context.report(String(error.message || error), id); }
    setTimeout(() => renderPane(id), 400);
  }
  async function sendCode(id, input) {
    const m = member(id), s = session(id), code = input.value.trim();
    if (!code || !supported(id)) return;
    input.value = '';
    try {
      await api.terminalCollaboration({ operation: 'chat-code', groupId: context.groupId(id), targetId: id, targetCreationId: s.creationId,
        targetProviderPid: m.providerPid, targetProvider: m.provider, code });
    } catch (error) { context.report(String(error.message || error), id); }
    setTimeout(() => renderPane(id), 600);
  }
  async function answerHeld(id, key) {
    const held = hookQuestions.find(item => item.key === key), picks = hookPicks.get(key) || {};
    if (!held) return;
    const answers = Object.fromEntries(held.questions.map(question => [question.question, [...(picks[question.question] || [])]]));
    try {
      await api.answerHookQuestion({ key, answers });
      hookQuestions = hookQuestions.filter(item => item.key !== key); hookPicks.delete(key);
    } catch (error) {
      // Answered in the popup or the terminal, or its wait ran out: the list is read again.
      hookQuestions = hookQuestions.filter(item => item.key !== key); hookPicks.delete(key);
      context.report(String(error.message || error), id); refreshHookQuestions();
    }
    renderPane(id);
  }

  // "멈춤": the AI stops the current turn (one Escape, guarded by the AI's identity).
  // With `keep`, a message sent mid-turn stays and goes in right after the stop.
  async function stop(id, keep = null) {
    const m = member(id), s = session(id);
    if (!supported(id)) { context.report(t('이 터미널의 AI를 아직 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.'), id); return; }
    if (keep) { keep.stopping = true; renderPane(id); }
    try {
      const result = await api.terminalCollaboration({ operation: 'chat-stop', groupId: context.groupId(id), targetId: id,
        targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider, ...(keep ? { keepJobId: keep.id } : {}) });
      for (const item of queues.get(id) || []) if (result?.stopped?.includes(item.id)) Object.assign(item, { state: 'failed', error: t('작업을 멈췄어요.') });
      if (keep && result?.taken) Object.assign(keep, { stopping: false, taken: true });
      if (!keep && result?.ok) clearRestored(id);
    } catch (error) {
      if (keep) keep.stopping = false;
      context.report(String(error.message || error), id);
    }
    renderPane(id);
  }
  // Empties the AI's input box (the cursor goes to the end, then Backspace).
  async function clearBox(id) {
    const box = context.readInputBox?.(id, member(id)?.provider);
    if (!box?.draft || typeof api.terminalWrite !== 'function') return;
    await api.terminalWrite(id, `\x05${'\x7f'.repeat([...box.draft].length + 8)}`, { deliveryId: `chat-clear:${crypto.randomUUID()}` }).catch(() => {});
    await pause(300);
  }
  // After 멈춤 Claude puts the stopped request back in its input box; the chat
  // already shows it, so it is taken out (only that text, nothing else).
  async function clearRestored(id) {
    const asked = (views.get(id)?.messages || []).filter(row => row.role === 'user').slice(-3).map(row => flat(row.text));
    for (let attempt = 0; attempt < 20; attempt++) {
      await pause(150);
      const box = context.readInputBox?.(id, member(id)?.provider);
      if (box?.draft && box.atEnd && asked.includes(flat(box.draft))) { await clearBox(id); return; }
    }
  }
  // "보내기 취소": a message sent mid-turn that Claude still holds in its queue
  // ("Press up to edit queued messages") comes back to the composer. Up takes
  // Claude's queued messages into its input box; they are cleared there, and any
  // other chat message that came out with it goes back into the queue. Anything
  // unexpected in the box is never cleared: it is queued again as it was.
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const flat = value => String(value || '').replace(/\s+/gu, ' ').trim();
  async function cancelSent(id, item) {
    const m = member(id), s = session(id), node = nodes.get(id);
    if (!supported(id) || m.provider !== 'claude' || typeof api.terminalWrite !== 'function') return;
    if (!waitingInTerminal(id)) { item.taken = true; renderPane(id); return; }
    item.cancelling = true; renderPane(id);
    const write = data => api.terminalWrite(id, data, { deliveryId: `chat-cancel:${crypto.randomUUID()}` });
    const waiting = (queues.get(id) || []).filter(entry => entry.state === 'sent' && entry.job?.midTurn && !entry.taken).sort((a, b) => a.sentAt - b.sentAt);
    try {
      await write('\x1b[A');
      let box = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        await pause(100);
        box = context.readInputBox?.(id, 'claude');
        if (box?.draft) break;
      }
      // Nothing came back: the turn had already taken it.
      if (!box?.draft) { Object.assign(item, { cancelling: false, taken: true }); renderPane(id); return; }
      const pulled = flat(box.draft), mine = waiting.filter(entry => pulled.includes(flat(entry.text)));
      if (!mine.includes(item) || flat(mine.map(entry => entry.text).join(' ')) !== pulled || !box.atEnd) {
        await write('\r');
        throw new Error(t('터미널 입력창에 다른 글이 함께 있어서 취소하지 않았어요.'));
      }
      await write(`\x05${'\x7f'.repeat([...box.draft].length + 8)}`);
      for (const other of mine.filter(entry => entry !== item)) { await pause(150); await write(`\x1b[200~${other.text}\x1b[201~\r`); }
      await api.terminalCollaboration({ operation: 'chat-cancel', groupId: context.groupId(id), targetId: id, jobId: item.id,
        targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider }).catch(() => null);
      leaveBubble(id, item);
      queues.set(id, (queues.get(id) || []).filter(entry => entry !== item));
      restoreDraft(node?.querySelector('.wb-chat-composer textarea'), item.text);
    } catch (error) {
      item.cancelling = false;
      context.report(String(error.message || error), id);
    }
    renderPane(id);
  }
  // The suggestion the AI shows in its empty input box (Claude's faint next
  // prompt) becomes the composer's placeholder; Tab takes it.
  function suggest(id) {
    const node = nodes.get(id), input = node?.querySelector('.wb-chat-composer textarea');
    if (!input) return;
    const m = member(id);
    const hint = m && !working(id) ? context.readInputBox?.(id, m.provider)?.suggestion || '' : '';
    if (node.dataset.suggestion !== hint) node.dataset.suggestion = hint;
    const text = hint ? `${hint}   ⇥ Tab` : t('AI에게 보낼 메시지');
    if (input.placeholder !== text) input.placeholder = text;
  }
  // Switching views carries what was being typed: the terminal's input box to
  // the composer (then cleared there with Backspace from its end), and the
  // composer's text into an empty terminal input box (pasted, not sent).
  function carryDraft(id, to) {
    const m = member(id), node = nodes.get(id), input = node?.querySelector('.wb-chat-composer textarea');
    if (!m || !input || !supported(id) || typeof api.terminalWrite !== 'function') return;
    const box = context.readInputBox?.(id, m.provider);
    if (!box?.found) return;
    const deliveryId = `chat-draft:${crypto.randomUUID()}`;
    if (to === 'chat' && box.draft && box.atEnd) {
      input.value = input.value.trim() ? `${input.value}\n${box.draft}` : box.draft;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const count = [...box.draft].length + 4;
      api.terminalWrite(id, `\x05${'\x7f'.repeat(count)}`, { deliveryId }).catch(() => {});
    } else if (to === 'terminal' && !box.draft) {
      const text = input.value.replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/gu, '').trim();
      if (!text) return;
      api.terminalWrite(id, `\x1b[200~${text}\x1b[201~`, { deliveryId }).then(() => { input.value = ''; input.style.height = ''; }).catch(() => {});
    }
  }

  // The "/" list of this terminal's AI, read again after 30 s or a new AI process.
  function slashCommands(id) {
    const m = member(id);
    if (!m || !PROVIDERS.includes(m.provider) || typeof api.slashCommands !== 'function') return Promise.resolve([]);
    const cached = commands.get(id);
    if (cached && cached.providerPid === m.providerPid && Date.now() - cached.at < 30000) return cached.promise;
    const promise = Promise.resolve(api.slashCommands({ id, provider: m.provider, providerPid: m.providerPid })).then(items => Array.isArray(items) ? items : []).catch(() => []);
    commands.set(id, { at: Date.now(), providerPid: m.providerPid, promise });
    return promise;
  }

  function addFiles(id, files) {
    const list = attachments.get(id) || [];
    for (const file of files) {
      if (list.length >= MAX_FILES) { context.report(t('파일은 한 번에 10개까지 첨부할 수 있어요.'), id); break; }
      if (file.size > MAX_FILE_BYTES) { context.report(`${file.name}: ${t('20MB보다 큰 파일은 첨부할 수 없어요.')}`, id); continue; }
      const item = { key: crypto.randomUUID(), file, name: file.name || 'image.png', size: file.size, image: /^image\//u.test(file.type), url: '' };
      list.push(item);
      if (item.image) thumbnail(file).then(url => { item.url = url; drawFiles(id); }).catch(() => { item.image = false; drawFiles(id); });
    }
    attachments.set(id, list);
    drawFiles(id);
  }
  // The page allows only data: images, so the preview is a small data: copy
  // (128px), which also keeps a large screenshot out of memory.
  async function thumbnail(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/png');
  }
  function removeFile(id, key) {
    attachments.set(id, (attachments.get(id) || []).filter(item => item.key !== key));
    drawFiles(id);
  }
  function clearFiles(id) {
    attachments.delete(id);
    drawFiles(id);
  }
  const fileSize = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  function drawFileRows(box, html) {
    const write = () => { box.innerHTML = html; }, M = window.WhiteboxMotion;
    if (!M) { write(); return; }
    M.update(box, { items: '.wb-chat-file', key: item => item.querySelector('[data-chat-unattach]').dataset.chatUnattach, from: 'none', leave: true }, write);
  }
  function drawFiles(id) {
    const box = nodes.get(id)?.querySelector('.wb-chat-files');
    if (!box) return;
    const list = attachments.get(id) || [];
    if (list.length) box.hidden = false;
    const pictures = list.filter(item => item.url && !item.seen);
    drawFileRows(box, list.map(item => item.image
      ? `<div class="wb-chat-file is-image" title="${esc(item.name)}">${item.url ? `<img src="${esc(item.url)}" alt="${esc(item.name)}">` : ''}<button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`
      : `<div class="wb-chat-file" title="${esc(item.name)}"><i>${esc((item.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</i><span><b>${esc(item.name)}</b><small>${esc(fileSize(item.size))}</small></span><button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`).join(''));
    box.hidden = !list.length;
    // A preview made a moment after its file takes the empty place.
    for (const item of pictures) { item.seen = true; window.WhiteboxMotion?.enter(box.querySelector(`[data-chat-unattach="${item.key}"]`)?.parentElement.querySelector('img'), { from: 'none' }); }
  }
  // Each file is written next to the app's data and its path goes into the message:
  // Claude and Codex open a path given in a request (an image as an image).
  async function savedPaths(id) {
    const list = attachments.get(id) || [];
    const paths = [];
    for (const item of list) {
      const saved = await api.saveChatAttachment({ name: item.name, type: item.file.type || '', data: new Uint8Array(await item.file.arrayBuffer()) });
      paths.push(saved.path);
    }
    return paths;
  }
  // A cancelled message goes back first; anything already typed stays below it.
  // ↑ in the message box brings back what was sent before, newest first, as
  // the AI's own input does; ↓ goes forward and past the newest empties the box.
  // Only from an empty box, or one still showing what ↑ put there, and only from
  // its first (↑) or last (↓) line, so moving inside a long message still works.
  const recalls = new WeakMap();    // textarea -> { list, index, shown }
  function sentTexts(id) {
    const texts = [...(views.get(id)?.messages || []).filter(row => row.role === 'user').map(row => row.text), ...(queues.get(id) || []).map(item => item.text)]
      .map(text => String(text || '').trim()).filter(Boolean);
    return texts.filter((text, index) => text !== texts[index - 1]);
  }
  function recall(id, input, back) {
    let state = recalls.get(input);
    if (state && input.value !== state.shown) { recalls.delete(input); state = null; }
    if (!state && (!back || input.value.trim())) return false;
    if (back ? input.value.slice(0, input.selectionStart).includes('\n') : input.value.slice(input.selectionEnd).includes('\n')) return false;
    state ||= { list: sentTexts(id), index: -1, shown: '' };
    const index = state.index + (back ? 1 : -1);
    if (index >= state.list.length) return state.index >= 0;
    if (index < 0) { recalls.delete(input); input.value = ''; }
    else { Object.assign(state, { index, shown: state.list[state.list.length - 1 - index] }); recalls.set(input, state); input.value = state.shown; }
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    menus.get(id)?.close();
    return true;
  }
  function restoreDraft(input, text) {
    if (!input) return;
    input.value = input.value.trim() ? `${text}\n\n${input.value}` : text;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function submit(id, input, { interrupt = false } = {}) {
    let text = input.value.replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/gu, '').trim();
    const files = attachments.get(id) || [];
    if (!text && !files.length) return;
    if (files.length) {
      if (!supported(id)) { context.report(t('이 터미널의 AI를 아직 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.'), id); return; }
      const form = input.closest('form');
      form.classList.add('is-saving');
      try { text = [text, ...await savedPaths(id)].filter(Boolean).join('\n'); }
      catch (error) { context.report(`${t('첨부한 파일을 저장하지 못했어요')}: ${error.message || error}`, id); return; }
      finally { form.classList.remove('is-saving'); }
      clearFiles(id);
    }
    if (text.length > 60000) { context.report(t('메시지가 너무 길어요. 60000자 이하로 나눠 보내 주세요.'), id); return; }
    const m = member(id), s = session(id);
    if (!supported(id)) { context.report(t('이 터미널의 AI를 아직 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.'), id); return; }
    const queue = queues.get(id) || [];
    if (queue.filter(item => item.state === 'queued').length >= 20) { context.report(t('보낼 메시지가 너무 많이 쌓였어요.'), id); return; }
    menus.get(id)?.close();
    queue.push({ id: crypto.randomUUID(), text, state: 'queued', reason: '', at: Date.now(), interrupt,
      targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider });
    queues.set(id, queue);
    input.value = '';
    input.style.height = '';
    renderPane(id);
    flush(id);
  }
  function retry(id, item) {
    const m = member(id), s = session(id), view = views.get(id);
    // Already delivered after all: nothing is sent again.
    if (view && gone(item, view, (view.messages || []).filter(message => message.role === 'user'))) {
      queues.set(id, (queues.get(id) || []).filter(entry => entry !== item)); renderPane(id); return;
    }
    if (!supported(id)) return;
    Object.assign(item, { id: crypto.randomUUID(), state: 'queued', reason: '', error: '', job: null,
      targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider });
    renderPane(id); flush(id);
  }

  // The model chip: the model this conversation uses now (from its own log). Pressing it
  // sends "/model" to the terminal, so the AI's own model menu (Claude's, Codex's model
  // and effort) comes up as the choice card above the composer: the real list, not one
  // Whitebox keeps. Not while the AI works or waits on a question, or while a message
  // from here is still on its way.
  function modelBusy(id) {
    return working(id) || Boolean(terminalQuestion(id) || heldQuestion(id)) || (queues.get(id) || []).some(item => item.state !== 'failed');
  }
  function renderModel(id, node) {
    const chip = node.querySelector('[data-chat-model]');
    if (!chip) return;
    chip.hidden = !supported(id);
    if (chip.hidden) return;
    const name = views.get(id)?.model || '', busy = modelBusy(id);
    const label = name || t('모델');
    const title = busy ? t('작업이 끝나면 모델을 바꿀 수 있어요') : name ? t('모델 바꾸기 · 지금 {model}').replace('{model}', name) : t('모델 바꾸기');
    const text = chip.querySelector('.wb-chat-model-name');
    if (text.textContent !== label) { const old = text.textContent; text.textContent = label; if (old && old !== t('모델')) window.WhiteboxMotion?.value(text, old); }
    if (chip.title !== title) { chip.title = title; chip.setAttribute('aria-label', title); }
    chip.disabled = busy;
  }
  function pickModel(id) {
    if (!supported(id) || modelBusy(id)) return;
    const m = member(id), s = session(id), queue = queues.get(id) || [];
    menus.get(id)?.close();
    queue.push({ id: crypto.randomUUID(), text: '/model', state: 'queued', reason: '', at: Date.now(), interrupt: false, model: true,
      targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider });
    queues.set(id, queue);
    renderPane(id);
    flush(id);
  }

  async function flush(id) {
    const queue = queues.get(id) || [];
    const item = queue.find(entry => entry.state === 'queued');
    if (!item || flushing.has(id)) return;
    const s = session(id), m = member(id);
    if (!s || s.creationId !== item.targetCreationId || (m?.providerPid > 0 && (m.providerPid !== item.targetProviderPid || m.provider !== item.targetProvider))) {
      Object.assign(item, { state: 'failed', error: t('AI 세션이 바뀌어서 보내지 않았어요.') }); renderPane(id); return;
    }
    // Main checks the terminal's own screen (under 10 s old) before typing and
    // answers 'screen' when it cannot; waiting here for a roster under 5 s old
    // kept messages on "checking the terminal" whenever a refresh ran late.
    if (!supported(id)) { item.reason = 'connection'; renderPane(id); return; }
    // One delivery at a time; a message typed while the AI works goes in now.
    if (queue.some(entry => entry.state === 'sending')) return;
    // Text in the AI's own input box would be sent with this message.
    if (m?.provider === 'claude' && context.readInputBox?.(id, 'claude')?.draft) { if (item.reason !== 'draft') { item.reason = 'draft'; renderPane(id); } return; }
    flushing.add(id); Object.assign(item, { state: 'sending', tried: true }); renderPane(id);
    try {
      const result = await api.terminalCollaboration({ operation: 'chat-send', id: item.id, groupId: context.groupId(id), targetId: id, message: item.text, interrupt: item.interrupt === true,
        targetCreationId: item.targetCreationId, targetProviderPid: item.targetProviderPid, targetProvider: item.targetProvider });
      if (result?.deferred) Object.assign(item, { state: 'queued', reason: result.reason });
      else if (result?.ok) { Object.assign(item, { state: 'sent', sentAt: Date.now(), job: result.job, divider: lastDivider(views.get(id)) }); context.submitted?.(result.job); }
      else Object.assign(item, { state: 'failed', error: result?.job?.error || t('터미널을 확인해 주세요.') });
    } catch (error) {
      Object.assign(item, { state: 'failed', error: String(error.message || error) });
    } finally {
      flushing.delete(id); renderPane(id);
    }
  }

  async function load(id) {
    const s = session(id);
    if (!s || loading.has(id)) return;
    loading.add(id);
    try {
      const previous = views.get(id);
      const sameTerminal = previous?.creationId === s.creationId;
      const held = sameTerminal && previous.history || chatRender.history.empty();
      const result = await api.terminalConversation({ id, creationId: s.creationId, revision: sameTerminal ? previous.revision : '', from: chatRender.history.from(held) });
      if (session(id)?.creationId !== s.creationId) return;
      // Rows read back while this request was out stay.
      const current = views.get(id)?.creationId === s.creationId ? views.get(id).history || held : held;
      if (!result?.available) views.set(id, { creationId: s.creationId, revision: '', history: current, messages: previous?.messages || [], error: previous?.messages?.length ? '' : t('이 터미널의 대화 기록을 아직 찾지 못했어요.') });
      else if (result.unchanged) views.set(id, { ...previous, working: result.working });
      else {
        const history = chatRender.history.live(current, result);
        views.set(id, { creationId: s.creationId, revision: result.revision, history, messages: chatRender.history.messages(history), working: result.working, waiting: result.waiting || [], model: typeof result.model === 'string' ? result.model : '', error: '' });
      }
      if (result?.available) readAt.set(id, performance.now());
      // A typed message leaves the queue once the transcript shows it.
      const users = (views.get(id).messages || []).filter(message => message.role === 'user');
      const queue = queues.get(id);
      // A mid-turn message shows up when the AI takes it in, which can take a long tool run.
      if (queue) queues.set(id, queue.filter(item => !gone(item, views.get(id), users)));
      // The model chip's "/model" has done its part once the AI's menu is up (Codex does not log it).
      if (queues.get(id)) queues.set(id, queues.get(id).filter(item => !(item.model && item.state === 'sent' && (terminalQuestion(id) || Date.now() - item.sentAt > 10000))));
    } catch (error) {
      views.set(id, { ...(views.get(id) || { messages: [] }), error: String(error.message || error) });
    } finally {
      loading.delete(id); renderPane(id);
    }
  }

  // The rows before the earliest one shown, back to the first conversation in the terminal.
  async function loadOlder(id) {
    const s = session(id), view = views.get(id);
    if (!s || !view?.history?.older || view.history.loading || view.creationId !== s.creationId) return;
    views.set(id, { ...view, history: { ...view.history, loading: true, error: '' } });
    renderPane(id);
    let page = null, failed = false;
    try { page = await api.terminalConversationOlder({ id, creationId: s.creationId, cursor: view.history.older, limit: 150 }); }
    catch { failed = true; }
    const current = views.get(id);
    if (!current || current.creationId !== s.creationId) return;
    const history = failed ? { ...current.history, loading: false, error: 'failed' } : chatRender.history.earlier(current.history, page);
    views.set(id, { ...current, history, messages: chatRender.history.messages(history) });
    renderPane(id);
  }

  function renderMode() {
    const host = root.querySelector('.wb-mode-switch');
    const visible = context.visibleIds().filter(supported);
    // Every AI terminal on screen as chat: 채팅. None: 터미널. Some of each:
    // neither is lit, so pressing either one turns them all that way (a lit
    // button would ignore the press).
    const chats = visible.filter(isChat).length;
    const mode = chats && chats === visible.length ? 'chat' : chats ? '' : 'terminal';
    const key = JSON.stringify([mode, visible.length > 0, t('터미널'), t('채팅')]);
    if (host && ui?.choices && key !== modeKey) {
      ui.choices(host, { value: mode, label: t('보기 방식'),
        options: [{ value: 'terminal', label: t('터미널') }, { value: 'chat', label: t('채팅'), disabled: !visible.length }],
        onChange: switchAll });
      host.removeAttribute('role'); host.removeAttribute('aria-label');
      host.querySelectorAll('[role="radio"]').forEach((button, index) => { button.dataset.workspaceMode = index ? 'chat' : 'terminal'; });
      modeKey = key;
    }
    for (const button of root.querySelectorAll('[data-workspace-mode]')) {
      button.disabled = button.dataset.workspaceMode === 'chat' && !visible.length;
      button.setAttribute('aria-pressed', String(button.dataset.workspaceMode === mode));
      button.title = button.disabled ? t('Claude나 Codex를 실행한 터미널이 화면에 있으면 채팅으로 볼 수 있어요.') : button.textContent;
    }
  }
  // The switch turns every Claude/Codex terminal on screen at once.
  function switchAll(value) {
    const switched = context.visibleIds().filter(id => supported(id) && isChat(id) !== (value === 'chat'));
    for (const id of switched) { if (value === 'terminal') carryDraft(id, 'terminal'); setMode(id, value); if (value === 'chat') entering.add(id); }
    context.save(); render();
    if (value === 'chat') for (const id of switched) carryDraft(id, 'chat');
    const id = context.activeId();
    if (isChat(id)) focus(id); else if (id) context.focusTerminal(id);
  }
  function focus(id) { requestAnimationFrame(() => chatNode(id)?.querySelector('textarea')?.focus({ preventScroll: true })); }

  function render() {
    for (const [id, pane] of context.panes()) {
      const chat = isChat(id);
      pane.node.classList.toggle('is-chat', chat);
      const toggle = pane.node.querySelector('[data-chat-terminal]');
      if (toggle) {
        toggle.hidden = !supported(id);
        toggle.setAttribute('aria-pressed', String(chat));
        toggle.title = chat ? t('터미널로 보기') : t('채팅으로 보기');
        toggle.setAttribute('aria-label', toggle.title);
      }
      if (chat) {
        const node = chatNode(id);
        if (!node) continue;
        // Switching to chat opens at the latest message. A hidden log also
        // loses its scroll position, so a log the user left at the bottom stays there.
        const opens = node.hidden || node.dataset.shown !== 'true', moved = !opens && placed.get(id) !== pane.node.parentElement;
        if (opens) { node.dataset.pinned = 'true'; newShow(node); }
        // Laid out again (a panel switch parks every pane and puts it back): a new showing too.
        else if (moved) newShow(node);
        placed.set(id, pane.node.parentElement);
        node.hidden = false; node.dataset.shown = 'true';
        node.style.top = `${pane.node.querySelector(':scope > header')?.offsetHeight || 40}px`;
        if (!views.has(id)) load(id);
        renderPane(id);
        keepPlace(node); requestAnimationFrame(() => keepPlace(node));
        // The person switched this terminal to chat: it comes over the terminal. A chat shown
        // for any other reason (a start, another panel) is just there.
        if (opens && entering.has(id)) window.WhiteboxMotion?.enter(node, { from: 'none' });
        if (moved) window.WhiteboxMotion?.keepBeat(node);
      } else if (nodes.get(id)) { if (!nodes.get(id).hidden) newShow(nodes.get(id)); nodes.get(id).hidden = true; delete nodes.get(id).dataset.shown; }
    }
    entering.clear();
    renderMode();
  }

  root.addEventListener('click', event => {
    const toggle = event.target.closest('[data-chat-terminal]');
    if (toggle) {
      const id = toggle.dataset.chatTerminal, next = isChat(id) ? 'terminal' : 'chat';
      if (next === 'terminal') carryDraft(id, 'terminal');
      setMode(id, next); if (next === 'chat') entering.add(id);
      context.save(); render();
      if (next === 'chat') carryDraft(id, 'chat');
      if (next === 'chat') focus(id); else context.focusTerminal(id);
    }
  });
  root.querySelectorAll('[data-workspace-mode]').forEach(button => button.addEventListener('click', () => switchAll(button.dataset.workspaceMode === 'chat' ? 'chat' : 'terminal')));
  setInterval(() => {
    const shown = context.visibleIds().filter(isChat);
    for (const id of shown) load(id);
    if (shown.length) refreshHookQuestions();
  }, POLL_MS);
  // The limits' reset countdown moves on while nothing else redraws the chat.
  setInterval(() => { for (const [id, node] of nodes) if (!node.hidden) renderUsage(id); }, 30000);
  // The working row's elapsed time ticks without redrawing the log.
  setInterval(() => {
    for (const node of nodes.values()) if (!node.hidden) for (const time of node.querySelectorAll('[data-chat-since]')) { const text = elapsed(Number(time.dataset.chatSince)); if (time.textContent !== text) time.textContent = text; }
  }, 1000);
  // Back from a locked screen or another app: every shown log returns to the reader's place.
  const keepAll = () => requestAnimationFrame(() => { for (const node of nodes.values()) if (!node.hidden) keepPlace(node); });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAll(); });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('focus', keepAll);
    // However a press ends: let go outside the window, taken over by a drag or a menu, or the window left.
    const letGo = () => { for (const node of nodes.values()) if (handsOn.get(node) === Infinity) handsOn.set(node, performance.now()); };
    for (const type of ['pointerup', 'pointercancel', 'dragend', 'drop', 'blur']) window.addEventListener(type, letGo, true);
    // None of those came (the end was seen by another window): the pointer comes back with no button down.
    for (const type of ['pointermove', 'pointerover']) window.addEventListener(type, event => { if (!event.buttons) letGo(); }, { capture: true, passive: true });
  }

  return {
    render, isChat, focus,
    // The view chosen for one terminal, whether or not its AI runs now: a
    // terminal pulled out into its own window keeps it there and back.
    modeOf: id => mode(id),
    setModeOf(id, value) {
      if (mode(id) === (value === 'chat' ? 'chat' : 'terminal')) return false;
      setMode(id, value);
      return true;
    },
    // Exposed for tests: the escaped Markdown and the request bubble.
    markdown, turnsOf, workLabel, toolDetail, gone,
    // Called after each collaboration sync with the backend's job list.
    observe(jobs) {
      const byId = new Map((jobs || []).filter(job => job.operation === 'chat').map(job => [job.id, job]));
      for (const [id, queue] of queues) {
        for (const item of queue) {
          const job = byId.get(item.id);
          if (!job || item.state !== 'sent') continue;
          item.job = job;
          if (['failed', 'interrupted', 'stopped'].includes(job.state)) Object.assign(item, { state: 'failed', error: job.error || (job.state === 'stopped' ? t('작업을 멈췄어요.') : t('터미널을 확인해 주세요.')) });
        }
        if (queue.some(item => item.state === 'queued')) flush(id);
      }
      render();
    },
    // Terminals with any message still in the chat queue: their screen must stay current.
    busyTargets() { return [...queues].filter(([, queue]) => queue.length).map(([id]) => id); },
    pendingJobs() {
      return [...queues].flatMap(([id, queue]) => queue.filter(item => ['sending', 'sent'].includes(item.state))
        .map(item => ({ id: item.id, targetId: id, targetCreationId: item.targetCreationId, targetProviderPid: item.targetProviderPid, targetProvider: item.targetProvider })));
    },
    forget(id) { clearFiles(id); modes.delete(id); queues.delete(id); views.delete(id); commands.delete(id); menus.delete(id); drawnTurns.delete(id); readAt.delete(id); watchers.get(id)?.disconnect(); watchers.delete(id); placed.delete(id); nodes.get(id)?.remove(); nodes.delete(id); },
    // Only the chosen view is kept; typed messages are never resent after a restart.
    serialize() { return [...modes].map(([id, value]) => ({ id, creationId: value.creationId, mode: value.mode })); },
    restore(saved) {
      for (const value of Array.isArray(saved) ? saved.slice(0, 200) : []) {
        if (typeof value?.id === 'string' && typeof value.creationId === 'string' && value.mode === 'chat') modes.set(value.id, { creationId: value.creationId, mode: 'chat' });
      }
    },
  };
};
