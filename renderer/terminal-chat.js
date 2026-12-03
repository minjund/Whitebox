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
  const MAX_FILES = 10, MAX_FILE_BYTES = 20 * 1024 * 1024;
  const CHAT_ICONS = {
    plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    slash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M15 4 9 20"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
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

  const chatRender = window.WhiteboxChatRender({ t, esc });
  const { markdown, toggle, copies, workLabel, toolDetail, turnHtml, turnsOf, slashMenu } = chatRender;
  const commands = new Map();       // id -> { at, providerPid, promise } of the "/" list
  const menus = new Map();          // id -> slash menu of the pane's composer
  const SENDER = { claude: 'Claude', codex: 'Codex' };
  const working = id => Boolean(views.get(id)?.working || member(id)?.activity?.state === 'working');

  const WAIT = {
    working: '앞 작업이 끝나면 보낼게요',
    previous: '앞 작업이 끝나면 보낼게요',
    draft: '터미널 입력창에 쓰던 글이 있어서 기다려요',
    prompt: '터미널의 질문에 먼저 답해 주세요',
    screen: '터미널 상태를 확인하는 중이에요',
    connection: '터미널 상태를 확인하는 중이에요',
  };
  const same = (a, b) => String(a || '').replace(/\s+/gu, ' ').trim() === String(b || '').replace(/\s+/gu, ' ').trim();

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
      turns.forEach((turn, index) => parts.push(turnHtml(id, turn, busy && index === turns.length - 1, sender)));
    }
    for (const item of queues.get(id) || []) {
      const status = item.state === 'sending' ? t(item.interrupt ? '작업을 멈추고 보내는 중…' : '보내는 중…')
        : item.state === 'sent' ? t(item.job?.interrupted || item.stopping ? '작업을 멈추고 보냈어요' : item.taken ? 'AI가 이미 이 메시지를 읽고 작업 중이에요' : item.job?.midTurn ? '작업 중에 넣었어요 · AI가 틈이 나면 읽어요' : '보냈어요')
          : item.state === 'failed' ? `${t('보내지 못했어요')} · ${item.error || ''}`
            : t(WAIT[item.reason] || '보낼 차례를 기다려요');
      const actions = item.state === 'failed' ? `<button type="button" data-chat-retry="${esc(item.id)}">${esc(t('다시 보내기'))}</button><button type="button" data-chat-discard="${esc(item.id)}">${esc(t('지우기'))}</button>`
        : item.state === 'queued' ? `${['draft', 'prompt'].includes(item.reason) ? '' : `<button type="button" data-chat-force="${esc(item.id)}">${esc(t('멈추고 보내기'))}</button>`}<button type="button" data-chat-discard="${esc(item.id)}">${esc(t('취소'))}</button>`
          // Sent while the AI works: it waits for the AI's next gap; this stops the turn so it goes now.
          : item.state === 'sent' && item.job?.midTurn && !item.stopping && !item.taken && working(id) && waitingInTerminal(id) ? `<button type="button" data-chat-stopsend="${esc(item.id)}">${esc(t('멈추고 보내기'))}</button>` : '';
      parts.push(`<div class="wb-chat-msg is-user is-pending" data-state="${esc(item.state)}"><div class="wb-chat-bubble"><div class="wb-chat-user-text">${esc(item.text).replace(/\n/gu, '<br>')}</div></div><div class="wb-chat-status">${esc(status)}${actions}</div></div>`);
    }
    const activity = member(id)?.activity;
    if (view?.working || activity?.state === 'working') {
      // The elapsed time ticks in place (data-chat-since), so the log's HTML stays the same.
      const since = Number(activity?.turn?.since) || 0, doing = doingText(activity?.progress);
      parts.push(`<div class="wb-chat-working" role="status"><i aria-hidden="true"></i><span>${esc(t('작업 중'))}</span>${since ? `<span class="wb-chat-working-sep">·</span><time data-chat-since="${since}">${esc(elapsed(since))}</time>` : ''}${doing ? `<span class="wb-chat-working-sep">·</span><span class="wb-chat-working-doing">${esc(doing)}</span>` : ''}</div>`);
    }
    return parts.join('');
  }

  // A message typed mid-turn still waits in the AI: Claude says so in its input
  // box until the turn takes it in (then stopping would stop its own answer).
  // Codex shows no such line; its message waits until the turn ends.
  function waitingInTerminal(id) {
    if (member(id)?.provider !== 'claude') return true;
    return /Press up to edit queued messages/u.test(String(context.readTerminal(id) || '').split('\n').slice(-30).join('\n'));
  }
  // What the AI is doing now, in words (from its own log, src/terminalProgress.js).
  // A file name is shown only for an edit; a bare tool target ("log") says nothing.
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
    const text = t(words[progress.phase === 'after' ? 1 : 0]);
    return progress.kind === 'edit' && progress.phase !== 'after' && progress.detail ? `${text} · ${progress.detail}` : text;
  }
  function elapsed(since) {
    const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000)), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
    if (hours) return t('{h}시간 {m}분').replace('{h}', String(hours)).replace('{m}', String(minutes % 60));
    if (minutes) return t('{m}분 {s}초').replace('{m}', String(minutes)).replace('{s}', String(seconds % 60));
    return t('{s}초').replace('{s}', String(seconds));
  }

  // The button's word, not the state "멈춤" (Stopped) the shared table already has.
  const stopLabel = () => ({ en: 'Stop', 'zh-CN': '停止' })[window.WhiteboxI18n?.getLocale?.()] || '멈춤';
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
    node.innerHTML = `<div class="wb-chat-log" role="log" aria-live="polite" tabindex="0"></div><div class="wb-chat-notice" hidden></div><div class="wb-chat-usage" hidden></div><form class="wb-chat-composer is-rich"><div class="wb-chat-slash" role="listbox" aria-label="${esc(t('명령과 스킬'))}" hidden></div><div class="wb-chat-files" hidden></div><textarea rows="1" aria-label="${esc(t('AI에게 보낼 메시지'))}" placeholder="${esc(t('AI에게 보낼 메시지 · / 명령·스킬'))}"></textarea><div class="wb-chat-bar"><button type="button" class="wb-chat-tool" data-chat-attach title="${esc(t('파일·이미지 첨부'))}" aria-label="${esc(t('파일·이미지 첨부'))}">${CHAT_ICONS.plus}</button><button type="button" class="wb-chat-tool" data-chat-slash-open title="${esc(t('명령·스킬'))}" aria-label="${esc(t('명령·스킬'))}">${CHAT_ICONS.slash}</button><span class="wb-chat-hint">${esc(t('이미지는 끌어 놓거나 붙여 넣어도 돼요'))}</span><span class="wb-chat-spacer"></span><button type="button" class="wb-chat-stop" title="${esc(t('지금 하던 작업을 멈춰요'))}" aria-label="${esc(stopLabel())}" hidden>${CHAT_ICONS.stop}<span>${esc(stopLabel())}</span></button><button type="submit" class="wb-chat-send" title="${esc(t('보내기'))} (Enter)">${CHAT_ICONS.up}<span class="wb-chat-sr">${esc(t('보내기'))}</span></button></div><input type="file" multiple hidden data-chat-file-input></form><div class="wb-chat-drop" hidden>${esc(t('여기에 놓으면 첨부돼요'))}</div>`;
    pane.node.querySelector('.wb-terminal-mount').after(node);
    const input = node.querySelector('textarea');
    const menu = slashMenu({ input, box: node.querySelector('.wb-chat-slash'), load: () => slashCommands(id) });
    menus.set(id, menu);
    input.addEventListener('keydown', event => {
      if (menu.keydown(event)) return;
      // Tab takes the AI's own suggestion shown in the empty box, as in the terminal.
      if (event.key === 'Tab' && !event.shiftKey && !input.value && node.dataset.suggestion) { event.preventDefault(); input.value = node.dataset.suggestion; input.dispatchEvent(new Event('input', { bubbles: true })); return; }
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
      if (event.target.closest('[data-chat-slash-open]')) {
        if (!input.value.startsWith('/')) { input.value = `/${input.value}`; input.dispatchEvent(new Event('input', { bubbles: true })); }
        input.focus(); input.setSelectionRange(1, 1);
        return;
      }
      const remove = event.target.closest('[data-chat-unattach]');
      if (remove) { removeFile(id, remove.dataset.chatUnattach); input.focus(); }
    });
    node.addEventListener('click', event => {
      const link = event.target.closest('a[data-chat-link]');
      if (link) { event.preventDefault(); if (/^https:\/\//u.test(link.href)) api.openExternal?.(link.href)?.catch?.(() => {}); return; }
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.chatToggle) { toggle(id, button.dataset.chatToggle); renderPane(id); return; }
      if (button.dataset.chatOlder !== undefined) { loadOlder(id); return; }
      if (button.dataset.chatCopy !== undefined) {
        const text = copies.get(id)?.[Number(button.dataset.chatCopy)];
        if (typeof text === 'string') Promise.resolve(api.writeClipboard ? api.writeClipboard(text) : navigator.clipboard?.writeText(text)).then(() => { button.dataset.copied = 'true'; setTimeout(() => delete button.dataset.copied, 1200); }).catch(() => {});
        return;
      }
      if (button.dataset.chatTerminalView !== undefined) { setMode(id, 'terminal'); context.save(); render(); context.focusTerminal(id); }
      if (button.dataset.chatRetry) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatRetry); if (item) retry(id, item); }
      if (button.dataset.chatStopsend) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatStopsend); if (item?.state === 'sent') stop(id, item); return; }
      if (button.dataset.chatForce) { const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatForce); if (item?.state === 'queued') { item.interrupt = true; renderPane(id); flush(id); } }
      // Cancelling a waiting message puts it back in the composer to edit or send later.
      if (button.dataset.chatDiscard) {
        const item = (queues.get(id) || []).find(entry => entry.id === button.dataset.chatDiscard);
        queues.set(id, (queues.get(id) || []).filter(entry => entry.id !== button.dataset.chatDiscard));
        if (item?.text) restoreDraft(node.querySelector('.wb-chat-composer textarea'), item.text);
        renderPane(id);
      }
    });
    // Where the reader is: at the latest message (pinned) or a distance from the bottom.
    // Only the reader's own scrolling moves it. A hidden or parked log reads as
    // scrolled to the top, and a resize or re-wrap moves scrollTop without the
    // reader; those are put back from the kept place instead.
    const log = node.querySelector('.wb-chat-log');
    // A gesture counts only for the showing of the log it was made in: showing the
    // log again (a panel switch, the chat toggle) resets its position, and that
    // reset must not be read as the reader's scroll.
    let touchedAt = 0, touchedShow = '';
    const touched = () => { touchedAt = performance.now(); touchedShow = node.dataset.show || ''; };
    for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) log.addEventListener(type, touched, { passive: true });
    log.addEventListener('scroll', () => {
      // A scroll while hidden is the lost position, never the reader.
      if (!log.clientHeight) { touchedAt = 0; return; }
      if (performance.now() - touchedAt > 1000 || touchedShow !== (node.dataset.show || '')) { keepPlace(node); return; }
      const fromBottom = log.scrollHeight - log.clientHeight - log.scrollTop;
      node.dataset.pinned = String(fromBottom < 48);
      node.dataset.fromBottom = String(Math.max(0, fromBottom));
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
  function newShow(node) { node.dataset.show = String(Number(node.dataset.show || 0) + 1); }
  function keepPlace(node) {
    const log = node.querySelector('.wb-chat-log');
    if (!log?.clientHeight) return;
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
    if (activity.context && Number.isFinite(Number(activity.context.percent))) gauges.push({ label: t('컨텍스트'), percent: Number(activity.context.percent), title: `${t('컨텍스트')} ${Math.round(Number(activity.context.percent))}%` });
    const limits = m?.provider === 'codex' ? activity.limits || account?.providers?.codex : m?.provider === 'claude' ? account?.providers?.claude : null;
    if (limits && limits.available !== false) {
      for (const [label, value] of [['5시간', limits.shortWindow], ['주간', limits.weekly]]) {
        if (!value || !Number.isFinite(Number(value.usedPercent))) continue;
        const passed = value.resetsAt && Date.parse(value.resetsAt) <= Date.now();
        gauges.push({ label: t(label), percent: passed ? 0 : Number(value.usedPercent), title: limitText(label, value) });
      }
    }
    return gauges.map(gauge => ({ ...gauge, percent: Math.max(0, Math.min(100, Math.round(gauge.percent))) }));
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
    const html = gauges.map(gauge => `<span class="wb-gauge" data-level="${gauge.percent >= 90 ? 'high' : gauge.percent >= 70 ? 'warn' : 'ok'}" title="${esc(gauge.title)}"><span class="wb-gauge-label">${esc(gauge.label)}</span><span class="wb-gauge-bar" aria-hidden="true"><i style="width:${gauge.percent}%"></i></span><b>${gauge.percent}%</b></span>`).join('');
    if (line.dataset.html !== html) { line.innerHTML = html; line.dataset.html = html; }
    line.dataset.text = text;
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', `${t('이 대화가 쓰는 컨텍스트와 계정의 사용 한도')}: ${text}`);
  }

  function renderPane(id) {
    const node = nodes.get(id);
    if (!node || node.hidden) return;
    const log = node.querySelector('.wb-chat-log'), html = logHtml(id);
    if (node.dataset.html !== html) {
      if (!node.dataset.html) node.dataset.pinned = 'true';
      // Rows added above keep the reader's place: the kept distance from the bottom.
      const watcher = watchers.get(id), old = log.firstElementChild;
      if (old) watcher?.unobserve(old);
      log.innerHTML = `<div class="wb-chat-column">${html}</div>`; node.dataset.html = html;
      // The content's own height (fonts, opened previews, re-wrap) keeps the place too.
      watcher?.observe(log.firstElementChild);
      // A request taller than the preview shows a fade and "더 보기" (Paseo's MessagePreview).
      for (const preview of log.querySelectorAll('[data-chat-preview]')) {
        const more = preview.scrollHeight > 241 || preview.classList.contains('is-open') && preview.scrollHeight > 240;
        preview.classList.toggle('has-more', more);
        preview.nextElementSibling.hidden = !more;
      }
      keepPlace(node);
    }
    node.querySelector('.wb-chat-stop').hidden = !working(id);
    suggest(id);
    const prompt = window.WhiteboxTerminalPrompts?.detectPendingPrompt(context.readTerminal(id) || '');
    const notice = node.querySelector('.wb-chat-notice');
    notice.hidden = !prompt;
    if (prompt) {
      const markup = `<span>${esc(t('AI가 터미널에서 답을 기다려요. 터미널에서 답해 주세요.'))}</span><button type="button" data-chat-terminal-view>${esc(t('터미널로 보기'))}</button>`;
      if (notice.innerHTML !== markup) notice.innerHTML = markup;
    }
    refreshAccount(); renderUsage(id);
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
    } catch (error) {
      if (keep) keep.stopping = false;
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
    const text = hint ? `${hint}   ⇥ Tab` : t('AI에게 보낼 메시지 · / 명령·스킬');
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
  function drawFiles(id) {
    const box = nodes.get(id)?.querySelector('.wb-chat-files');
    if (!box) return;
    const list = attachments.get(id) || [];
    box.hidden = !list.length;
    box.innerHTML = list.map(item => item.image
      ? `<div class="wb-chat-file is-image" title="${esc(item.name)}">${item.url ? `<img src="${esc(item.url)}" alt="${esc(item.name)}">` : ''}<button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`
      : `<div class="wb-chat-file" title="${esc(item.name)}"><i>${esc((item.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</i><span><b>${esc(item.name)}</b><small>${esc(fileSize(item.size))}</small></span><button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`).join('');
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
    const m = member(id), s = session(id);
    if (!supported(id)) return;
    Object.assign(item, { id: crypto.randomUUID(), state: 'queued', reason: '', error: '', job: null,
      targetCreationId: s.creationId, targetProviderPid: m.providerPid, targetProvider: m.provider });
    renderPane(id); flush(id);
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
    flushing.add(id); item.state = 'sending'; renderPane(id);
    try {
      const result = await api.terminalCollaboration({ operation: 'chat-send', id: item.id, groupId: context.groupId(id), targetId: id, message: item.text, interrupt: item.interrupt === true,
        targetCreationId: item.targetCreationId, targetProviderPid: item.targetProviderPid, targetProvider: item.targetProvider });
      if (result?.deferred) Object.assign(item, { state: 'queued', reason: result.reason });
      else if (result?.ok) { Object.assign(item, { state: 'sent', sentAt: Date.now(), job: result.job }); context.submitted?.(result.job); }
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
        views.set(id, { creationId: s.creationId, revision: result.revision, history, messages: chatRender.history.messages(history), working: result.working, error: '' });
      }
      // A typed message leaves the queue once the transcript shows it.
      const users = (views.get(id).messages || []).filter(message => message.role === 'user');
      const queue = queues.get(id);
      // A mid-turn message shows up when the AI takes it in, which can take a long tool run.
      if (queue) queues.set(id, queue.filter(item => !(item.state === 'sent' && (users.some(message => same(message.text, item.text) && Date.parse(message.timestamp) >= item.at - 5000) || Date.now() - item.sentAt > (item.job?.midTurn ? 900000 : 120000)))));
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
    const chat = visible.length > 0 && visible.every(isChat);
    const key = JSON.stringify([chat, visible.length > 0, t('터미널'), t('채팅')]);
    if (host && ui?.choices && key !== modeKey) {
      ui.choices(host, { value: chat ? 'chat' : 'terminal', label: t('보기 방식'),
        options: [{ value: 'terminal', label: t('터미널') }, { value: 'chat', label: t('채팅'), disabled: !visible.length }],
        onChange: switchAll });
      host.removeAttribute('role'); host.removeAttribute('aria-label');
      host.querySelectorAll('[role="radio"]').forEach((button, index) => { button.dataset.workspaceMode = index ? 'chat' : 'terminal'; });
      modeKey = key;
    }
    for (const button of root.querySelectorAll('[data-workspace-mode]')) {
      button.disabled = button.dataset.workspaceMode === 'chat' && !visible.length;
      button.setAttribute('aria-pressed', String(button.dataset.workspaceMode === (chat ? 'chat' : 'terminal')));
      button.title = button.disabled ? t('Claude나 Codex를 실행한 터미널이 화면에 있으면 채팅으로 볼 수 있어요.') : button.textContent;
    }
  }
  // The switch turns every Claude/Codex terminal on screen at once.
  function switchAll(value) {
    const switched = context.visibleIds().filter(id => supported(id) && isChat(id) !== (value === 'chat'));
    for (const id of switched) { if (value === 'terminal') carryDraft(id, 'terminal'); setMode(id, value); }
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
        if (node.hidden || node.dataset.shown !== 'true') { node.dataset.pinned = 'true'; newShow(node); }
        // Laid out again (a panel switch parks every pane and puts it back): a new showing too.
        else if (placed.get(id) !== pane.node.parentElement) newShow(node);
        placed.set(id, pane.node.parentElement);
        node.hidden = false; node.dataset.shown = 'true';
        node.style.top = `${pane.node.querySelector(':scope > header')?.offsetHeight || 40}px`;
        if (!views.has(id)) load(id);
        renderPane(id);
        keepPlace(node); requestAnimationFrame(() => keepPlace(node));
      } else if (nodes.get(id)) { if (!nodes.get(id).hidden) newShow(nodes.get(id)); nodes.get(id).hidden = true; delete nodes.get(id).dataset.shown; }
    }
    renderMode();
  }

  root.addEventListener('click', event => {
    const toggle = event.target.closest('[data-chat-terminal]');
    if (toggle) {
      const id = toggle.dataset.chatTerminal, next = isChat(id) ? 'terminal' : 'chat';
      if (next === 'terminal') carryDraft(id, 'terminal');
      setMode(id, next); context.save(); render();
      if (next === 'chat') carryDraft(id, 'chat');
      if (next === 'chat') focus(id); else context.focusTerminal(id);
    }
  });
  root.querySelectorAll('[data-workspace-mode]').forEach(button => button.addEventListener('click', () => switchAll(button.dataset.workspaceMode === 'chat' ? 'chat' : 'terminal')));
  setInterval(() => {
    for (const id of context.visibleIds()) if (isChat(id)) load(id);
  }, POLL_MS);
  // The working row's elapsed time ticks without redrawing the log.
  setInterval(() => {
    for (const node of nodes.values()) if (!node.hidden) for (const time of node.querySelectorAll('[data-chat-since]')) { const text = elapsed(Number(time.dataset.chatSince)); if (time.textContent !== text) time.textContent = text; }
  }, 1000);
  // Back from a locked screen or another app: every shown log returns to the reader's place.
  const keepAll = () => requestAnimationFrame(() => { for (const node of nodes.values()) if (!node.hidden) keepPlace(node); });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAll(); });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('focus', keepAll);

  return {
    render, isChat, focus,
    // Exposed for tests: the escaped Markdown and the request bubble.
    markdown, turnsOf, workLabel, toolDetail,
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
    forget(id) { clearFiles(id); modes.delete(id); queues.delete(id); views.delete(id); commands.delete(id); menus.delete(id); watchers.get(id)?.disconnect(); watchers.delete(id); placed.delete(id); nodes.get(id)?.remove(); nodes.delete(id); },
    // Only the chosen view is kept; typed messages are never resent after a restart.
    serialize() { return [...modes].map(([id, value]) => ({ id, creationId: value.creationId, mode: value.mode })); },
    restore(saved) {
      for (const value of Array.isArray(saved) ? saved.slice(0, 200) : []) {
        if (typeof value?.id === 'string' && typeof value.creationId === 'string' && value.mode === 'chat') modes.set(value.id, { creationId: value.creationId, mode: 'chat' });
      }
    },
  };
};
