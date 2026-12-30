'use strict';
// The card that shows over a rule of "코드로 보기" (renderer/chat-render.js) or
// the reply's words about it: the rule, the code that makes it true as the file
// has it now (src/chatCodePolicy.js reads it inside the terminal's folder), and
// what those lines do.
(function exposeChatPolicy(root) {
  root.WhiteboxChatPolicy = function createChatPolicy({ api, t, esc, session, item }) {
    let card = null, shown = '', hideTimer = 0, asked = 0;
    function ensure() {
      if (card) return card;
      card = document.createElement('div');
      card.className = 'wb-chat-policy-card';
      card.setAttribute('role', 'tooltip');
      card.hidden = true;
      card.addEventListener('pointerenter', () => clearTimeout(hideTimer));
      card.addEventListener('pointerleave', () => hide());
      return card;
    }
    function hide(now = false) {
      clearTimeout(hideTimer);
      const go = () => { if (card) card.hidden = true; shown = ''; };
      if (now) go(); else hideTimer = setTimeout(go, 180);
    }
    function codeHtml(found, entry) {
      if (found?.status === 'same') {
        return `<pre class="wb-chat-policy-code">${found.lines.map(line => `<span class="${line.hit ? 'is-hit' : ''}"><i>${line.n}</i>${esc(line.text) || ' '}</span>`).join('')}</pre>`;
      }
      // The file no longer has these lines (or cannot be read): what the AI wrote then.
      const lines = String(entry.after || '').split('\n').slice(0, 48);
      return `<pre class="wb-chat-policy-code is-then">${lines.map(line => `<span class="is-hit"><i></i>${esc(line) || ' '}</span>`).join('')}</pre>`;
    }
    function place(target, chat) {
      // Beside the whole list of rules, so the card never covers the next rule.
      const anchor = target.closest('.wb-chat-policy') || target;
      const box = anchor.getBoundingClientRect(), area = chat.getBoundingClientRect();
      card.style.maxWidth = `${Math.max(280, Math.min(640, area.width - 24))}px`;
      const width = card.offsetWidth, height = card.offsetHeight;
      const left = Math.max(area.left + 12, Math.min(box.left, area.right - width - 12));
      const below = box.bottom + 6 + height <= window.innerHeight - 8;
      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(below ? box.bottom + 6 : Math.max(8, box.top - 6 - height))}px`;
    }
    function draw(target, chat, entry, found) {
      const where = found?.status === 'same' ? `${found.file}:${found.first === found.last ? found.first : `${found.first}-${found.last}`}` : (entry.label || entry.file);
      const status = !found ? `<p class="wb-chat-policy-status">${esc(t('지금 파일에서 읽는 중…'))}</p>`
        : found.status === 'changed' ? `<p class="wb-chat-policy-status">${esc(t('지금 파일은 이 코드와 달라요 · AI가 바꾼 그대로 보여요'))}</p>`
          : found.status === 'missing' ? `<p class="wb-chat-policy-status">${esc(t('이 파일은 지금 없어요 · AI가 바꾼 그대로 보여요'))}</p>`
            : found.status === 'hidden' ? `<p class="wb-chat-policy-status">${esc(t('이 파일은 읽지 않아요 · AI가 바꾼 그대로 보여요'))}</p>` : '';
      card.innerHTML = `<div class="wb-chat-policy-card-rule">${esc(entry.rule || t('업무 규칙 없음 · 정리나 테스트'))}<span>${esc(t('AI 해석'))}</span></div>`
        + `<div class="wb-chat-policy-card-file">${esc(where)}</div>${status}${codeHtml(found, entry)}`
        + (entry.explain ? `<p class="wb-chat-policy-card-explain">${esc(entry.explain)}</p>` : '');
      if (card.parentNode !== chat) chat.append(card);
      card.hidden = false;
      place(target, chat);
    }
    async function show(id, target, chat) {
      const key = target.dataset.chatPolicyItem, entry = item(id, key);
      if (!entry) return;
      clearTimeout(hideTimer);
      ensure();
      if (shown === `${id}\n${key}` && !card.hidden) return;
      shown = `${id}\n${key}`;
      const mine = ++asked;
      draw(target, chat, entry, null);
      let found;
      try {
        found = await api.terminalCollaboration({ operation: 'chat-code-lines', id, targetId: id, creationId: session(id)?.creationId || '', file: entry.file, after: entry.after });
      } catch { found = { status: 'hidden' }; }
      // Still the card that was asked for.
      if (mine === asked && shown === `${id}\n${key}` && target.isConnected) draw(target, chat, entry, found);
    }
    // One pane's chat: hover or focus on a rule or a marked phrase.
    function attach(node, id) {
      const over = event => {
        const target = event.target.closest?.('[data-chat-policy-item]');
        if (target && node.contains(target)) show(id, target, node);
      };
      const out = event => {
        const target = event.target.closest?.('[data-chat-policy-item]');
        if (target && !target.contains(event.relatedTarget) && !card?.contains(event.relatedTarget)) hide();
      };
      node.addEventListener('pointerover', over);
      node.addEventListener('focusin', over);
      node.addEventListener('pointerout', out);
      node.addEventListener('focusout', out);
      node.addEventListener('keydown', event => { if (event.key === 'Escape' && card && !card.hidden) hide(true); });
      node.querySelector('.wb-chat-log')?.addEventListener('scroll', () => hide(true), { passive: true });
    }
    return { attach, hide };
  };
})(window);
