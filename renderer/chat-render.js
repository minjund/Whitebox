'use strict';
// Conversation rendering shared by the desktop chat panes
// (renderer/terminal-chat.js) and the phone page (renderer/phone/phone.js):
// escaped Markdown, the request bubble, work rows and turns. Pure string
// building; the caller supplies t() and esc() and owns the DOM.
(function exposeChatRender(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  if (root) root.WhiteboxChatRender = factory;
})(typeof window !== 'undefined' ? window : globalThis, function createChatRender({ t, esc, loadDetail = null, onDetail = null, logo = () => '', loadPolicy = null }) {
  // Minimal, escaped Markdown: paragraphs, headings, nested lists (numbering
  // kept across blank lines), fenced code, quotes, rules, inline code, bold and
  // tables. https links open in the browser; other links show their text only.
  function inline(value) {
    const codes = [];
    return esc(value)
      // A web address in backticks (an AI's usual `http://localhost:3000`) is a link too.
      .replace(/`([^`\n]+)`/gu, (_, code) => `\u0000${codes.push(/^https?:\/\/[^\s<>]+$/u.test(code) ? `<a href="${code}" data-chat-link><code>${code}</code></a>` : `<code>${code}</code>`) - 1}\u0000`)
      .replace(/\*\*([^*\n]+)\*\*/gu, '<strong>$1</strong>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/gu, (_, text, url) => `<a href="${url}" data-chat-link>${text}</a>`)
      .replace(/\[([^\]\n]+)\]\([^)\n]+\)/gu, '$1')
      .replace(/(^|[\s(（])(https?:\/\/[^\s<>()（）]+[^\s<>()（）.,;:!?。，、'"])/gu, (_, lead, url) => `${lead}<a href="${url}" data-chat-link>${url}</a>`)
      .replace(/\u0000(\d+)\u0000/gu, (_, index) => codes[Number(index)]);
  }
  function markdown(text) {
    const lines = String(text || '').split('\n');
    let html = '', para = [], code = null, table = [], quote = [], blank = false;
    const stack = []; // open lists: { indent, tag }
    const flushPara = () => { if (para.length) html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; };
    const closeLists = (indent = -1) => { while (stack.length && stack.at(-1).indent > indent) html += `</li></${stack.pop().tag}>`; };
    const flushQuote = () => { if (quote.length) html += `<blockquote>${quote.map(inline).join('<br>')}</blockquote>`; quote = []; };
    const flushTable = () => {
      if (!table.length) return;
      const rows = table.filter(row => !/^\s*\|?\s*:?-{2,}/u.test(row)).map(row => row.trim().replace(/^\||\|$/gu, '').split('|').map(cell => cell.trim()));
      html += `<div class="wb-chat-table"><table>${rows.map((row, index) => `<tr>${row.map(cell => index ? `<td>${inline(cell)}</td>` : `<th>${inline(cell)}</th>`).join('')}</tr>`).join('')}</table></div>`;
      table = [];
    };
    const flushBlocks = () => { flushPara(); flushQuote(); flushTable(); closeLists(); };
    for (const line of lines) {
      if (code) {
        if (/^\s*```/u.test(line)) { html += `<pre><code>${esc(code.join('\n'))}</code></pre>`; code = null; } else code.push(line);
        continue;
      }
      if (/^\s*```/u.test(line)) { flushBlocks(); code = []; blank = false; continue; }
      if (!line.trim()) { flushPara(); flushQuote(); flushTable(); blank = true; continue; }
      const item = line.match(/^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/u);
      if (item) {
        flushPara(); flushQuote(); flushTable();
        const indent = item[1].replace(/\t/gu, '    ').length, tag = item[2] ? 'ul' : 'ol';
        closeLists(indent);
        if (stack.at(-1)?.indent === indent && stack.at(-1).tag !== tag) html += `</li></${stack.pop().tag}>`;
        if (!stack.length || indent > stack.at(-1).indent) {
          const start = tag === 'ol' && Number(item[3]) > 1 ? ` start="${Number(item[3])}"` : '';
          html += `<${tag}${start}>`; stack.push({ indent, tag });
        } else html += '</li>';
        html += `<li>${inline(item[4])}`;
        blank = false;
        continue;
      }
      // An indented line right under a list item continues that item.
      if (stack.length && !blank && /^\s{2,}\S/u.test(line)) { html += `<br>${inline(line.trim())}`; continue; }
      if (stack.length && blank && line.match(/^\s*/u)[0].length > stack.at(-1).indent) { html += `<p>${inline(line.trim())}</p>`; blank = false; continue; }
      closeLists();
      blank = false;
      if (/^\s*\|.*\|\s*$/u.test(line)) { flushPara(); flushQuote(); table.push(line); continue; }
      flushTable();
      const heading = line.match(/^(#{1,6})\s+(.*)$/u);
      if (heading) { flushPara(); flushQuote(); html += `<h4 data-level="${heading[1].length}">${inline(heading[2])}</h4>`; continue; }
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(line)) { flushPara(); flushQuote(); html += '<hr>'; continue; }
      const quoted = line.match(/^\s*>\s?(.*)$/u);
      if (quoted) { flushPara(); quote.push(quoted[1]); continue; }
      flushQuote(); para.push(line);
    }
    if (code) html += `<pre><code>${esc(code.join('\n'))}</code></pre>`;
    flushBlocks();
    return html;
  }

  // The conversation layout follows Paseo's agent stream (Apache-2.0, Copyright
  // (c) 2025-present Mohamed Boudra; see renderer/THIRD_PARTY_NOTICES.md): the request in
  // a right-aligned bubble, the answer as plain
  // Markdown with no bubble and consecutive tool calls in one disclosure row.
  // Unlike Paseo, a finished turn is not folded: what the AI said on the way
  // stays where it was, in full, and only the tool calls stay folded. Unlike
  // Paseo, the request is not capped at 240px: a long paste shows in full.
  // Ported from packages/app/src/components/message.tsx,
  // components/user-message/index.tsx, agent-stream/spacing.ts,
  // agent-stream/turn-collapse/ and tool-calls/detail-level/overview/.
  const CONTINUED = /^This session is being continued from a previous conversation/u;
  const ICONS = {
    shell: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 10 3 2-3 2M12 15h5"/>',
    read: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
    agent: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/>',
    other: '<path d="M14 6.5a4 4 0 0 0 5 5l-8 8a2 2 0 0 1-3-3l8-8z"/>',
    wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    think: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>',
    summary: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  };
  const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  const open = new Map();   // id -> disclosure keys the person opened
  // The whole of an opened tool or thinking row, read on request (loadDetail):
  // "<chat id>\n<row id>" -> { state: 'loading' | 'done' | 'error', value }.
  const details = new Map();
  function detailOf(id, row) {
    if (!row.more || !loadDetail) return null;
    const key = `${id}\n${row.id}`;
    let entry = details.get(key);
    if (!entry) {
      entry = { state: 'loading', value: null };
      details.set(key, entry);
      Promise.resolve().then(() => loadDetail(id, row.id)).then(value => {
        Object.assign(entry, value?.available ? { state: 'done', value } : { state: 'error' });
      }, () => { entry.state = 'error'; }).finally(() => {
        // A failed read can be tried again by opening the row again.
        if (entry.state === 'error') details.delete(key);
        onDetail?.(id);
      });
    }
    return entry;
  }
  const lengthNote = (value, key) => value?.[`${key}Length`] ? `\n… (${t('너무 길어서 앞부분만 보여요')} · ${Number(value[`${key}Length`]).toLocaleString()}${t('자')})` : '';
  const copies = new Map(); // id -> texts behind the copy buttons of the last render
  const isOpen = (id, key) => open.get(id)?.has(key) || false;
  function toggle(id, key) {
    const keys = open.get(id) || new Set();
    if (keys.has(key)) keys.delete(key); else keys.add(key);
    open.set(id, keys);
  }
  function clock(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleTimeString((typeof window !== 'undefined' && window.WhiteboxI18n?.getLocaleTag?.()) || [], { hour: '2-digit', minute: '2-digit' }) : '';
  }
  const fmt = (key, count) => t(key).replace('{n}', String(count));
  // What a tool call did and on what, from its name and recorded input.
  // Codex rows are the calls themselves (a code-mode cell is split into its
  // calls by the parser); `exec` alone is a cell that called no tool.
  function toolKind(tool) {
    const name = String(tool.title || '').toLowerCase();
    // Polling a command that is already running, not new work.
    if (name === 'write_stdin' || name === 'wait') return 'wait';
    if (name === 'exec') return 'other';
    if (/^(bash|shell|exec|exec_command|local_shell|command|run_command|terminal)/u.test(name)) return 'shell';
    if (/^(read|view|cat|notebookread|open_file)/u.test(name)) return 'read';
    if (/^(edit|write|multiedit|apply_patch|notebookedit|str_replace|create_file|update_file)/u.test(name)) return 'edit';
    if (/^(grep|glob|search|websearch|web_search|webfetch|fetch|ls|find|toolsearch|list)/u.test(name)) return 'search';
    if (/^(task|agent|subagent)/u.test(name)) return 'agent';
    return 'other';
  }
  // The files a patch (Codex apply_patch) adds, changes or deletes.
  const patchFiles = text => [...new Set([...String(text || '').matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gmu)].map(match => match[1].trim()))];
  function toolDetail(tool) {
    const text = String(tool.text || '').trim();
    if (toolKind(tool) === 'wait') return '';
    const files = patchFiles(text);
    if (files.length) return files.join(', ');
    try {
      const value = JSON.parse(text);
      if (value && typeof value === 'object') {
        const pick = ['command', 'cmd', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt'].map(key => value[key]).find(item => typeof item === 'string' && item.trim());
        return (pick || Object.values(value).find(item => typeof item === 'string') || '').split('\n')[0];
      }
    } catch { /* plain text input */ }
    return text.split('\n')[0];
  }
  // One sentence of what a stretch of work did, as Paseo's overview label.
  function workLabel(tools) {
    const edited = new Set(), read = new Set();
    let commands = 0, searches = 0, other = 0, thoughts = 0;
    for (const tool of tools) {
      if (tool.role === 'thinking') { thoughts += 1; continue; }
      const kind = toolKind(tool);
      if (kind === 'wait') continue;
      const files = kind === 'edit' ? patchFiles(tool.text) : [];
      if (files.length) for (const file of files) edited.add(file);
      else if (kind === 'edit') edited.add(toolDetail(tool));
      else if (kind === 'read') read.add(toolDetail(tool));
      else if (kind === 'shell') commands += 1;
      else if (kind === 'search') searches += 1;
      else other += 1;
    }
    return [[edited.size, '파일 {n}개 편집'], [commands, '명령 {n}개 실행'], [read.size, '파일 {n}개 읽음'], [searches, '{n}회 검색'], [other, '기타 도구 {n}개'], [thoughts, '생각 {n}번']]
      .filter(([count]) => count > 0).map(([count, key]) => fmt(key, count)).join(' · ');
  }
  function disclosure(key, expanded, icon, label, secondary = '', extra = '') {
    return `<button type="button" class="wb-chat-badge ${extra}" data-chat-toggle="${esc(key)}" aria-expanded="${expanded}"><span class="wb-chat-badge-icon">${svg(icon)}</span><span class="wb-chat-badge-label">${esc(label)}</span>${secondary ? `<span class="wb-chat-badge-detail">${esc(secondary)}</span>` : ''}<span class="wb-chat-badge-chevron">${svg('chevron')}</span></button>`;
  }
  // An opened tool row shows its whole input and its output; a thinking row its
  // whole text. Until they are read the preview stands, with a word that more comes.
  function toolBody(id, tool) {
    const entry = detailOf(id, tool), value = entry?.state === 'done' ? entry.value : null;
    const status = entry?.state === 'loading' ? `<p class="wb-chat-detail-status">${esc(t('전체 내용을 불러오는 중…'))}</p>`
      : entry?.state === 'error' ? `<p class="wb-chat-detail-status">${esc(t('전체 내용을 불러오지 못했어요 · 다시 열어 보세요'))}</p>` : '';
    if (tool.role === 'thinking') return `<pre class="wb-chat-tool-detail is-thinking">${esc(value ? value.text + lengthNote(value, 'text') : tool.text)}</pre>${status}`;
    if (!value) return `<pre class="wb-chat-tool-detail">${esc(tool.text || t('추가 세부 정보가 없어요'))}</pre>${status}`;
    const output = value.output == null ? `<p class="wb-chat-detail-status">${esc(t('아직 결과가 없어요'))}</p>`
      : `<pre class="wb-chat-tool-detail is-output${value.failed ? ' is-failed' : ''}">${esc((value.output || t('출력 없음')) + lengthNote(value, 'output'))}</pre>`;
    return `<pre class="wb-chat-tool-detail">${esc((value.input || t('추가 세부 정보가 없어요')) + lengthNote(value, 'input'))}</pre><div class="wb-chat-detail-label">${esc(t(value.failed ? '결과 (실패)' : '결과'))}</div>${output}`;
  }
  function toolHtml(id, tool) {
    const key = `tool:${tool.id}`, expanded = isOpen(id, key);
    const head = tool.role === 'thinking'
      ? disclosure(key, expanded, 'think', t('생각'), String(tool.text || '').trim().split('\n')[0])
      : disclosure(key, expanded, toolKind(tool), tool.title || t('도구'), toolDetail(tool));
    return `<div class="wb-chat-work">${head}${expanded ? toolBody(id, tool) : ''}</div>`;
  }
  // A stopped turn says so in words; a "! command" shows what it printed.
  function eventHtml(row) {
    if (row.kind === 'stopped') return `<div class="wb-chat-event is-stopped" role="note">${esc(t('여기서 멈췄어요'))}</div>`;
    if (row.kind === 'account') return `<div class="wb-chat-event is-account" role="note"><strong>${esc(t('다른 계정의 세션이라 Claude가 보내지 않았어요'))}</strong><span>${esc(t('다음에 보내는 글은 쓸 계정을 고르는 데만 쓰이고 AI에는 가지 않아요. 계정을 고른 뒤 하려던 말을 다시 보내 주세요.'))}</span></div>`;
    return `<pre class="wb-chat-event is-output">${esc(row.text || t('출력 없음'))}</pre>`;
  }
  // What the AI says while it works: a smaller line with a dot, in full, so the
  // answer under it still stands out.
  function noteHtml(id, row) {
    return `<div class="wb-chat-msg is-ai is-note"><div class="wb-chat-text">${markdown(row.text)}</div></div>`;
  }
  // Rows of agent work: consecutive tool calls (and the thinking between them)
  // share one row that opens to each. The rows before `answer` are notes; that
  // row is the answer.
  const isWork = row => row.role === 'tool' || row.role === 'thinking';
  // The rows behind each element of an AI bubble, in order: [[row], [tool, tool], …].
  function stepsOf(rows) {
    const steps = [];
    for (const row of rows) {
      if (isWork(row) && steps.length && isWork(steps.at(-1)[0])) steps.at(-1).push(row);
      else steps.push([row]);
    }
    return steps;
  }
  function rowsHtml(id, rows, answer = 0) {
    const parts = [];
    let next = 0;
    for (const group of stepsOf(rows)) {
      const row = group[0], index = next;
      next += group.length;
      if (row.role === 'event') { parts.push(eventHtml(row)); continue; }
      if (!isWork(row) && index < answer) { parts.push(noteHtml(id, row)); continue; }
      if (!isWork(row)) { parts.push(`<div class="wb-chat-msg is-ai${index === answer && index > 0 ? ' is-answer' : ''}"><div class="wb-chat-text">${markdown(row.text)}</div></div>`); continue; }
      if (group.length === 1) parts.push(toolHtml(id, row));
      else {
        const key = `group:${row.id}`, expanded = isOpen(id, key);
        const last = group.filter(item => item.role === 'tool').at(-1);
        parts.push(`<div class="wb-chat-work">${disclosure(key, expanded, last ? toolKind(last) : 'think', workLabel(group) || t('작업 자세히 보기'))}${expanded ? `<div class="wb-chat-rail">${group.map(tool => toolHtml(id, tool)).join('')}</div>` : ''}</div>`);
      }
    }
    return parts.join('');
  }
  function copyButton(id, text, label) {
    const list = copies.get(id) || [];
    list.push(text); copies.set(id, list);
    return `<button type="button" class="wb-chat-copy" data-chat-copy="${list.length - 1}" title="${esc(label)}" aria-label="${esc(label)}">${svg('copy')}</button>`;
  }
  // A request shows in full, however long: a long paste is not folded into a
  // "[Pasted text +N lines]" chip or a 240px preview. Copy takes the whole text too.
  const plain = text => esc(text).replace(/\n/gu, '<br>');
  function userTextHtml(text) {
    return `<div class="wb-chat-user-text">${plain(text)}</div>`;
  }
  function userHtml(id, message) {
    if (CONTINUED.test(message.text)) {
      const key = `summary:${message.id}`, expanded = isOpen(id, key);
      return `<div class="wb-chat-compaction">${disclosure(key, expanded, 'summary', t('이전 대화 요약'))}${expanded ? `<div class="wb-chat-text">${markdown(message.text)}</div>` : ''}</div>`;
    }
    const time = clock(message.timestamp);
    return `<div class="wb-chat-msg is-user"><div class="wb-chat-bubble">${userTextHtml(message.text)}</div><div class="wb-chat-trailing">${time ? `<time>${esc(time)}</time>` : ''}${copyButton(id, message.text, t('복사'))}</div></div>`;
  }
  // A turn: the request, its work, and the answer. Nothing the AI said is folded
  // away when the turn ends; tool calls stay in their rows.
  // Laid out like a messenger: the request on the right, the AI's work and
  // answer in one bubble on the left under the AI's name.
  function turnHtml(id, turn, live, sender = '') {
    // Where an earlier transcript of the terminal ends (/clear, a restarted AI).
    // Whitebox's own line (src/claudeAccountSwitch.js); the AI never sees it.
    if (turn.divider?.kind === 'account-switch') {
      const name = side => side?.name || t('기본 프로필'), { from, to } = turn.divider;
      return `<div class="wb-chat-divider is-switched" role="note"><span>${esc(t('Claude 계정을 {from}에서 {to}로 바꿨어요').replace('{from}', name(from)).replace('{to}', name(to)))}</span></div>`;
    }
    if (turn.divider) return `<div class="wb-chat-divider" role="separator"><span>${esc(t('여기서 새 대화를 시작했어요'))}</span></div>`;
    const user = turn.user ? userHtml(id, turn.user) : '';
    const rows = turn.rows;
    if (!rows.length) return `<section class="wb-chat-turn">${user}</section>`;
    const parts = [];
    let last = -1;
    for (let index = rows.length - 1; index >= 0; index--) if (rows[index].role === 'assistant') { last = index; break; }
    // While it works, words with a step after them are not the answer yet.
    parts.push(rowsHtml(id, rows, live && last < rows.length - 1 ? rows.length : Math.max(0, last)));
    const edits = loadPolicy && !live && last >= 0 ? rows.filter(row => row.role === 'tool' && toolKind(row) === 'edit') : [];
    if (edits.length) {
      const key = rows[last].id;
      policyAsks.set(`${id}\n${key}`, { rowIds: edits.map(row => row.id), reply: rows[last].text });
      const done = policies.get(`${id}\n${key}`);
      if (done?.state === 'done') for (const item of done.value.items || []) if (item.quote) parts[parts.length - 1] = markQuote(parts[parts.length - 1], item.quote, `${key}#${item.n}`);
      parts.push(policyHtml(id, key));
    }
    if (!live && last >= 0) {
      const time = clock(rows[last].timestamp);
      parts.push(`<div class="wb-chat-footer">${copyButton(id, rows[last].text, t('답 복사'))}${time ? `<time>${esc(time)}</time>` : ''}</div>`);
    }
    const name = sender ? `<div class="wb-chat-sender">${logo(sender)}${esc(sender)}</div>` : '';
    return `<section class="wb-chat-turn">${user}<div class="wb-chat-ai">${name}<div class="wb-chat-ai-bubble">${parts.join('')}</div></div></section>`;
  }
  // "코드로 보기" under an answer that changed code (desktop only: loadPolicy).
  // The rules come from a separate request (src/chatCodePolicy.js) when pressed:
  // "<chat id>\n<answer row id>" -> { state: 'loading' | 'done' | 'error', value }.
  const policies = new Map(), policyAsks = new Map();
  const policyItems = new Map(); // "<chat id>\n<answer row id>#<n>" -> item, for the hover card
  function askPolicy(id, key) {
    const ask = policyAsks.get(`${id}\n${key}`);
    if (!ask || !loadPolicy) return;
    const entry = { state: 'loading', value: null };
    policies.set(`${id}\n${key}`, entry);
    Promise.resolve().then(() => loadPolicy(id, ask)).then(value => {
      Object.assign(entry, value?.ok ? { state: 'done', value } : { state: 'error', value });
    }, () => { entry.state = 'error'; }).finally(() => onDetail?.(id));
  }
  const policyItem = (id, key) => policyItems.get(`${id}\n${key}`) || null;
  const POLICY_FAILED = { hidden: '보낼 수 있는 바뀐 코드가 없어요', nothing: '이 답에서 바꾼 코드를 찾지 못했어요',
    session: '터미널이 다시 시작돼서 읽을 수 없어요', not_installed: '이 컴퓨터에서 AI 프로그램을 찾지 못했어요', account: '이 채팅의 Claude 계정을 찾지 못했어요',
    timeout: '설명이 너무 오래 걸려서 멈췄어요 · 다시 눌러 보세요' };
  // Why a change was not sent, file by file (at most a few, then a count).
  const SKIP_WHY = { outside: '폴더와 그 git 저장소 밖', name: '민감한 파일', secret: '비밀값이 들어 있음', size: '너무 큼', limit: '한 번에 보낼 수 있는 양을 넘음' };
  function skippedHtml(skipped = [], left = 0) {
    const list = Array.isArray(skipped) ? skipped : [];
    if (!list.length && !left) return '';
    const shownRows = list.slice(0, 5).map(item => `<li><code>${esc(item.file || '')}</code> · ${esc(t(SKIP_WHY[item.why] || SKIP_WHY.outside))}</li>`).join('');
    const more = Math.max(list.length, left) - Math.min(list.length, 5);
    const rest = more > 0 ? `<li>${esc(t('외 {n}개').replace('{n}', String(more)))}</li>` : '';
    return `<div class="wb-chat-policy-left"><p>${esc(t('보내지 않은 변경 {n}개').replace('{n}', String(Math.max(list.length, left))))}</p><ul>${shownRows}${rest}</ul></div>`;
  }
  // Marks the reply's words that talk about a change: the first time they appear
  // as text (not inside a tag), once.
  function markQuote(html, quote, key) {
    const needle = esc(quote);
    for (let at = html.indexOf(needle); at >= 0; at = html.indexOf(needle, at + 1)) {
      if (html.lastIndexOf('<', at) > html.lastIndexOf('>', at)) continue;
      return `${html.slice(0, at)}<span class="wb-chat-policy-quote" data-chat-policy-item="${esc(key)}" tabindex="0">${needle}</span>${html.slice(at + needle.length)}`;
    }
    return html;
  }
  function policyHtml(id, key) {
    const entry = policies.get(`${id}\n${key}`);
    const note = `<span class="wb-chat-policy-note">${esc(t('바꾼 코드를 설명용 AI에 보내요'))}</span>`;
    if (!entry) return `<div class="wb-chat-policy is-ask"><button type="button" class="wb-chat-policy-ask" data-chat-policy="${esc(key)}">${svg('edit')}<span>${esc(t('코드로 보기'))}</span></button>${note}</div>`;
    if (entry.state === 'loading') return `<div class="wb-chat-policy is-loading" role="status">${esc(t('바꾼 코드에서 규칙을 찾는 중…'))}</div>`;
    if (entry.state === 'error') {
      const reason = POLICY_FAILED[entry.value?.reason] || '규칙을 만들지 못했어요 · 다시 눌러 보세요';
      return `<div class="wb-chat-policy is-error"><span>${esc(t(reason))}</span><button type="button" class="wb-chat-policy-ask" data-chat-policy="${esc(key)}">${esc(t('다시 해 보기'))}</button>${skippedHtml(entry.value?.skipped)}</div>`;
    }
    const { items = [], left = 0, skipped = [] } = entry.value;
    const rows = items.map(item => {
      const itemKey = `${key}#${item.n}`;
      policyItems.set(`${id}\n${itemKey}`, item);
      const name = String(item.label || item.file || '').split('/').pop();
      return `<li><button type="button" class="wb-chat-policy-item${item.rule ? '' : ' is-plain'}" data-chat-policy-item="${esc(itemKey)}"><span class="wb-chat-policy-rule">${esc(item.rule || t('업무 규칙 없음 · 정리나 테스트'))}</span><span class="wb-chat-policy-file">${esc(name)}</span></button></li>`;
    }).join('');
    return `<div class="wb-chat-policy is-done"><div class="wb-chat-policy-head">${esc(t('이 답이 바꾼 규칙'))}<span>${esc(t('AI 해석'))}</span></div><ul>${rows}</ul>${skippedHtml(skipped, left)}</div>`;
  }
  function turnsOf(messages) {
    const turns = [];
    let turn = null;
    for (const message of messages) {
      if (message.role === 'divider' || message.kind === 'account-switch') { turns.push({ divider: message, rows: [] }); turn = null; continue; }
      if (message.role === 'user') { turn = { user: message, rows: [] }; turns.push(turn); continue; }
      if (!turn) { turn = { user: null, rows: [] }; turns.push(turn); }
      // The same words again in one turn are a repeated record, not a new answer.
      if (message.role === 'assistant' && turn.rows.some(row => row.role === 'assistant' && row.text === message.text)) continue;
      turn.rows.push(message);
    }
    return turns;
  }

  // The "/" list of a composer (the one DOM helper here): typing "/" (or "$"
  // for a Codex skill) at the start of the message lists the AI's commands and
  // skills; arrows move, Tab or Enter picks, Esc closes. `load()` resolves the
  // catalog items { name, description, source, insert }. `paint(write, rows)` runs each
  // drawing, so a page can show the mark going from row to row; `rows` names the list.
  const SOURCE = { builtin: '기본 명령', skill: '스킬', plugin: '플러그인', user: '내 명령', project: '프로젝트 명령' };
  function slashMenu({ input, box, load, paint = write => write() }) {
    let items = [], index = 0, token = 0;
    const query = () => {
      const match = input.value.slice(0, input.selectionStart ?? input.value.length).match(/^\s*([/$])([\w.:-]*)$/u);
      return match ? match[2].toLowerCase() : null;
    };
    // The rows stay in the hidden box: emptied, it would shrink while it fades out.
    function close() { token += 1; items = []; box.hidden = true; }
    const listed = () => items.map(item => item.insert).join('\n');
    function draw() { paint(drawRows, listed()); }
    function drawRows() {
      box.hidden = false;
      box.innerHTML = items.length ? items.map((item, n) => `<button type="button" role="option" aria-selected="${n === index}" data-slash="${n}"><b>${esc(item.insert)}</b><span>${esc(item.description)}</span><small>${esc(t(SOURCE[item.source] || ''))}</small></button>`).join('')
        : `<p>${esc(t('맞는 명령이나 스킬이 없어요'))}</p>`;
      box.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    }
    // The arrows only move the mark; the rows stay the ones they are.
    function mark() {
      box.querySelectorAll('[data-slash]').forEach((row, n) => row.setAttribute('aria-selected', String(n === index)));
      box.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    }
    async function update() {
      const q = query();
      if (q === null) { close(); return; }
      const mine = ++token;
      let all = [];
      try { all = await load(); } catch { all = []; }
      if (mine !== token || query() !== q) return;
      const key = item => `${item.name} ${item.insert}`.toLowerCase();
      items = [...all.filter(item => item.name.toLowerCase().startsWith(q) || item.insert.slice(1).toLowerCase().startsWith(q)),
        ...all.filter(item => !(item.name.toLowerCase().startsWith(q) || item.insert.slice(1).toLowerCase().startsWith(q))
          && (key(item).includes(q) || String(item.description || '').toLowerCase().includes(q)))].slice(0, 80);
      index = 0; draw();
    }
    function pick(n) {
      const item = items[n];
      if (!item) return;
      const rest = input.value.slice(input.selectionStart ?? input.value.length).replace(/^\S*/u, '').trimStart();
      input.value = `${item.insert} ${rest}`;
      const caret = item.insert.length + 1;
      input.setSelectionRange?.(caret, caret);
      close(); input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.addEventListener('input', update);
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 150));
    box.addEventListener('mousedown', event => event.preventDefault());
    box.addEventListener('click', event => { const button = event.target.closest('[data-slash]'); if (button) pick(Number(button.dataset.slash)); });
    return {
      open: () => !box.hidden,
      close,
      // Call first from the composer's keydown; true when the list used the key.
      keydown(event) {
        if (box.hidden || event.isComposing || event.keyCode === 229) return false;
        if (event.key === 'Escape') { event.preventDefault(); close(); return true; }
        if (!items.length) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          index = (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; paint(mark, listed()); return true;
        }
        if ((event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey) || event.key === 'Tab') { event.preventDefault(); pick(index); return true; }
        return false;
      },
    };
  }

  // Reading back: a chat holds earlier rows (read on request, back to the first
  // conversation in the terminal) above the live rows (read on every change).
  // While it holds earlier rows it asks for the live rows from the first one it
  // shows (`from`), so nothing between them is skipped; a reply without `from`
  // starts over. `older` is where reading back goes on, null at the very start.
  const history = {
    empty: () => ({ earlier: [], live: [], older: null, liveFrom: '', loading: false, error: '' }),
    live(state, result) {
      const rows = result?.messages || [];
      if (result?.from && state.earlier.length && result.from === state.liveFrom) return { ...state, live: rows };
      const cut = Math.max(0, result?.liveFrom ? rows.findIndex(row => row.id === result.liveFrom) : 0);
      // The newest rows moved on past rows already shown: those stay, as earlier
      // rows, so nothing on screen drops away while the AI goes on.
      const shown = [...state.earlier, ...state.live];
      const at = rows.length ? shown.findIndex(row => row.id === rows[0].id) : -1;
      // Reading back goes on from the first row shown: the reply's own place when it
      // starts there too, else the place kept from before.
      if (at >= 0) return { ...state, loading: false, earlier: [...shown.slice(0, at), ...rows.slice(0, cut)], live: rows.slice(cut), liveFrom: result?.liveFrom || rows[0].id, older: at === 0 ? result?.older || null : state.older };
      return { ...history.empty(), earlier: rows.slice(0, cut), live: rows.slice(cut), older: result?.older || null, liveFrom: result?.liveFrom || rows[0]?.id || '' };
    },
    earlier(state, page) {
      const seen = new Set([...state.earlier, ...state.live].map(row => row.id));
      return { ...state, loading: false, error: '', earlier: [...(page?.messages || []).filter(row => !seen.has(row.id)), ...state.earlier], older: page?.older || null };
    },
    messages: state => [...state.earlier, ...state.live],
    // The `from` to ask the live rows with, or '' for the newest ones.
    from: state => state.earlier.length ? state.liveFrom : '',
    topHtml(state) {
      if (!state.live.length && !state.earlier.length) return '';
      if (state.loading) return `<p class="wb-chat-more" data-chat-older-state="loading">${esc(t('이전 대화를 불러오는 중…'))}</p>`;
      if (state.older) return `<p class="wb-chat-more"><button type="button" class="wb-chat-older" data-chat-older>${esc(state.error ? t('이전 대화를 불러오지 못했어요 · 다시 시도') : t('이전 대화 더 보기'))}</button></p>`;
      return `<p class="wb-chat-more" data-chat-older-state="start">${esc(t('대화 시작'))}</p>`;
    },
  };

  // Whether a message the chat sent is the one the AI logged. An attached image
  // goes as its file's path on a line of its own; Claude logs it as "[Image #9]"
  // (and "[Image: source: …]"). Compared as they were, such a message never
  // matched: it showed twice, and as still waiting after the AI had read it.
  const IMAGE_PATH_LINE = /^[ \t]*(?:\/|[A-Za-z]:\\)[^\n]*\.(?:png|jpe?g|gif|webp)[ \t]*$/gimu;
  const messageKey = text => String(text || '').replace(IMAGE_PATH_LINE, ' ').replace(/\[Image(?: #\d+|: source: [^\]\n]*)\]/gu, ' ').replace(/\s+/gu, ' ').trim();
  const sameMessage = (a, b) => messageKey(a) === messageKey(b);

  return { askPolicy, policyItem, markdown, inline, svg, isOpen, toggle, copies, details, workLabel, toolDetail, toolKind, rowsHtml, stepsOf, userHtml, userTextHtml, turnHtml, turnsOf, slashMenu, history, sameMessage };
});
