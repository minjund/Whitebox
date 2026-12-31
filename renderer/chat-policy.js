'use strict';
// The card that shows over the reply's words about a rule (답 속 정책 링크,
// renderer/chat-render.js) or a change the words do not mention: the rule, the code that makes it true as the file
// has it now (src/chatCodePolicy.js reads it inside the terminal's folder), and
// what those lines do.
(function exposeChatPolicy(root) {
  // 설정 > 실험실. Kept in this window's storage, which a pulled-out window
  // shares; `since` is when "답 속 정책 링크" was turned on: only answers that
  // finish after it send their code on their own.
  const LABS_KEY = 'whitebox:labs';
  const labsListeners = new Set();
  function labsRead() {
    try {
      const value = JSON.parse(root.localStorage?.getItem(LABS_KEY) || '{}');
      return { policyLinks: value?.policyLinks === true, policyLinksSince: Number(value?.policyLinksSince) || 0 };
    } catch { return { policyLinks: false, policyLinksSince: 0 }; }
  }
  root.WhiteboxLabs = {
    get: labsRead,
    set(change) {
      const next = { ...labsRead(), ...change };
      if (change.policyLinks === true && !labsRead().policyLinks) next.policyLinksSince = Date.now();
      try { root.localStorage?.setItem(LABS_KEY, JSON.stringify(next)); } catch { /* storage full: stays as it was */ }
      labsListeners.forEach(listener => listener(labsRead()));
    },
    onChange(listener) { labsListeners.add(listener); return () => labsListeners.delete(listener); },
  };
  root.addEventListener?.('storage', event => { if (event.key === LABS_KEY) labsListeners.forEach(listener => listener(labsRead())); });

  root.WhiteboxChatPolicy = function createChatPolicy({ api, t, esc, session, item }) {
    // pinned: a click on a link keeps its card until Esc, another click or a click elsewhere.
    let card = null, shown = '', hideTimer = 0, asked = 0, pinned = false;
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
    function hide(now = false, force = false) {
      clearTimeout(hideTimer);
      if (pinned && !force) return;
      if (force) pinned = false;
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
        if (pinned) return;
        const target = event.target.closest?.('[data-chat-policy-item]');
        if (target && node.contains(target)) show(id, target, node);
      };
      node.addEventListener('click', event => {
        const target = event.target.closest?.('.wb-chat-policy-quote[data-chat-policy-item], .wb-chat-policy-rest [data-chat-policy-item]');
        if (!target || !node.contains(target)) return;
        event.preventDefault();
        const same = pinned && shown === `${id}\n${target.dataset.chatPolicyItem}`;
        pinned = false;
        if (same) { hide(true, true); return; }
        show(id, target, node);
        pinned = true;
      });
      const out = event => {
        const target = event.target.closest?.('[data-chat-policy-item]');
        if (target && !target.contains(event.relatedTarget) && !card?.contains(event.relatedTarget)) hide();
      };
      node.addEventListener('pointerover', over);
      node.addEventListener('focusin', over);
      node.addEventListener('pointerout', out);
      node.addEventListener('focusout', out);
      node.addEventListener('keydown', event => { if (event.key === 'Escape' && card && !card.hidden) hide(true, true); });
      node.ownerDocument.addEventListener('pointerdown', event => {
        if (!pinned || card?.contains(event.target) || event.target.closest?.('[data-chat-policy-item]')) return;
        hide(true, true);
      }, true);
      node.querySelector('.wb-chat-log')?.addEventListener('scroll', () => hide(true, true), { passive: true });
    }
    return { attach, hide: () => hide(true, true) };
  };
})(window);
