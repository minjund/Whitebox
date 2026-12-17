(function exposeTerminalPromptParser(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WhiteboxTerminalPrompts = api;
})(typeof window !== 'undefined' ? window : globalThis, function createTerminalPromptParser() {
  'use strict';

  function stripTerminalControls(value) {
    return String(value || '')
      .replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '')
      .replace(/\x1bP[\s\S]*?\x1b\\/g, '')
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b[@-_]/g, '')
      .replace(/\r/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  }

  function compactEditedTarget(value) {
    return String(value || '')
      .replace(/([/\\-])\s*\n\s*/g, '$1')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/[─━═]{3,}/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s›>*-]+/, '')
      .trim()
      .slice(0, 520);
  }

  function detectCodexEditApproval(value) {
    // Full-screen CLI redraws leave earlier approval screens in the PTY replay.
    // Only inspect the frame after the most recent clear-screen sequence.
    const frame = String(value || '').split(/\x1b\[(?:2|3)J/u).at(-1);
    const text = stripTerminalControls(frame);
    const question = 'Would you like to make the following edits?';
    const start = text.toLowerCase().lastIndexOf(question.toLowerCase());
    if (start < 0 || text.length - start > 6_000) return null;
    const choiceBlock = text.slice(start, start + 1_800);
    if (!/Yes,\s*proceed\s*\(y\)/i.test(choiceBlock)
      || !/don't\s+ask\s+again[\s\S]{0,120}\(a\)/i.test(choiceBlock)
      || !/tell\s+Codex\s+what\s+to\s+do\s+differently[\s\S]{0,120}\(esc\)/i.test(choiceBlock)) return null;
    const before = text.slice(Math.max(0, start - 1_600), start);
    const editedAt = before.toLowerCase().lastIndexOf('edited ');
    const target = compactEditedTarget(editedAt >= 0 ? before.slice(editedAt + 'edited '.length) : '');
    const fingerprint = `codex-edit:${target || choiceBlock.replace(/\s+/g, ' ').slice(0, 280)}`;
    return {
      kind: 'codex-edit-approval',
      fingerprint,
      title: '파일 수정 승인',
      question: 'AI가 요청한 파일 수정을 적용할까요?',
      detail: target || '수정할 파일과 변경 내용을 확인한 뒤 진행 방법을 선택하세요.',
      choices: [
        { id: 'proceed', label: '이번 수정 진행', key: 'y', tone: 'approve' },
        { id: 'always', label: '이 파일은 다시 묻지 않고 진행', key: 'a', tone: 'remember' },
        { id: 'reject', label: '거절하고 수정 방향 입력', key: 'Escape', tone: 'reject', requiresText: true },
      ],
    };
  }

  function detectPendingPrompt(value) {
    return detectCodexEditApproval(value);
  }

  // A choice the AI shows in its own terminal and waits on: Claude's question
  // (AskUserQuestion: "☐ Fruit", "Which fruit do you like?", "❯ 1. Apple" with a
  // description row, "Enter to select · ↑/↓ to navigate · Esc to cancel") and
  // its permission prompt ("Do you want to proceed?" "❯ 1. Yes"). A number key
  // picks an option; on a multi-select page it ticks one ("1. [✔] Small") and
  // Tab goes on. The person's own input row ("❯ " below it) means no dialog.
  const CHOICE_ROW = /^\s*(?:([❯›>])\s*)?(\d{1,2})\.\s+(\S.*)$/u;
  const RULE_ROW = /^\s*[─━]{6,}\s*$/u;
  // The dashed rule a permission prompt draws around what it would run.
  const DASH_ROW = /^\s*╌{6,}\s*$/u;
  const TOP_RULE_ROW = /^\s*▔{20,}\s*$/u;
  const CHOICE_FOOTER = /Enter to (?:select|confirm|submit)|Esc to (?:cancel|exit|go back)|(?:↑\/↓|Arrow keys) to navigate/iu;
  function detectChoicePrompt(value) {
    const lines = stripTerminalControls(String(value || '').split(/\x1b\[(?:2|3)J/u).at(-1)).split('\n').map(line => line.replace(/\s+$/u, ''));
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    const tail = lines.slice(-44);
    let cursor = -1;
    for (let row = tail.length - 1; row >= 0 && cursor < 0; row--) if (CHOICE_ROW.exec(tail[row])?.[1]) cursor = row;
    if (cursor < 0) return null;
    const below = tail.slice(cursor + 1);
    if (below.some(line => /^\s*[❯›](?!\s*\d{1,2}\.\s)/u.test(line))) return null;
    const indent = line => line.length - line.trimStart().length;
    const optionIndent = line => { const match = CHOICE_ROW.exec(line); return match ? indent(line.replace(/^(\s*)[❯›>]\s*/u, '$1  ')) : -1; };
    // The option block: numbered rows, their deeper description rows, and a rule between options.
    const inBlock = (row, step) => {
      const line = tail[row];
      if (line === undefined) return false;
      if (CHOICE_ROW.test(line)) return true;
      if (RULE_ROW.test(line)) { const next = tail[row + step]; return next !== undefined && CHOICE_ROW.test(next); }
      return Boolean(line.trim()) && indent(line) >= 4 && !CHOICE_FOOTER.test(line);
    };
    let first = cursor, last = cursor;
    while (first > 0 && inBlock(first - 1, -1)) first--;
    while (last < tail.length - 1 && inBlock(last + 1, 1)) last++;
    while (first < cursor && !CHOICE_ROW.test(tail[first])) first++;
    const choices = [];
    for (let row = first; row <= last; row++) {
      const match = CHOICE_ROW.exec(tail[row]);
      if (match) {
        const box = /^\[([ ✔✓xX])\]\s*/u.exec(match[3]);
        const label = match[3].replace(/^\[[ ✔✓xX]\]\s*/u, '').replace(/\s{2,}.*$/u, '').trim();
        choices.push({ id: match[2], key: match[2], label, description: '', ...(box ? { checked: box[1] !== ' ' } : {}),
          ...(/^Type something\.?$/iu.test(label) ? { free: true } : {}), ...(match[1] ? { current: true } : {}) });
        continue;
      }
      const option = choices.at(-1);
      if (option && !RULE_ROW.test(tail[row]) && indent(tail[row]) > optionIndent(tail[first])) option.description = `${option.description} ${tail[row].trim()}`.trim().slice(0, 400);
    }
    if (choices.length < 2 || new Set(choices.map(choice => choice.id)).size !== choices.length) return null;
    // The question: the rows just above the options, up to a rule, the tab row or a blank.
    const tabs = [], above = [];
    let header = '';
    // Blank rows can sit between the header, the question and the options.
    for (let row = first - 1, gap = 0; row >= 0 && first - row <= 10; row--) {
      const line = tail[row].trim();
      if (RULE_ROW.test(tail[row]) || DASH_ROW.test(tail[row])) break;
      if (!line) { if (above.length) gap++; continue; }
      const marks = [...line.matchAll(/([☐☒✔])\s*([^☐☒✔←→]+)/gu)];
      if (marks.length >= 2 || /^←/u.test(line)) { for (const mark of marks) tabs.push({ label: mark[2].trim(), done: mark[1] !== '☐' }); break; }
      const single = /^[☐☒]\s*(\S.*)$/u.exec(line);
      if (single) { header = single[1].trim(); break; }
      if (gap || above.length >= 4) break;
      above.unshift(line);
    }
    // The question can sit above what it is about ("Would you like to run the following command?" … "$ npm test").
    let question = above.join(' ').replace(/\s+/gu, ' ').trim(), detail = '';
    if (question && !/[?？:：]\s*$/u.test(question)) {
      const asked = tail.slice(Math.max(0, first - 12), first).findLastIndex(line => /[?？]\s*$/u.test(line.trim()));
      if (asked >= 0) { const at = Math.max(0, first - 12) + asked; detail = question; question = tail[at].trim(); }
    } else if (question) {
      // What it asks about: the rows just above the question, up to a rule ("Bash command", the command).
      const top = first - above.length - 1, context = [];
      for (let row = top; row >= 0 && top - row < 10 && !RULE_ROW.test(tail[row]) && !TOP_RULE_ROW.test(tail[row]); row--) if (tail[row].trim() && !DASH_ROW.test(tail[row])) context.unshift(tail[row].trim());
      detail = context.join('\n').slice(0, 600);
    }
    // A rule drawn on the same rows as the words (Claude's /model menu) is not part of the question.
    question = question.replace(/[─━═▔]{3,}/gu, ' ').replace(/\s+/gu, ' ').trim();
    const footer = below.some(line => CHOICE_FOOTER.test(line));
    // "Select login method:" has no footer: its options are the last thing drawn.
    const closes = /[:：]\s*$/u.test(question) && last === tail.length - 1;
    if (!question || !footer && !closes && !/[?？]\s*$/u.test(question)) return null;
    const multi = choices.some(choice => typeof choice.checked === 'boolean');
    return {
      kind: 'choice',
      fingerprint: `choice:${question}|${tabs.map(tab => tab.label).join(',')}|${choices.map(choice => `${choice.label}${choice.checked ? '*' : ''}`).join('|')}`.slice(0, 900),
      title: header || tabs.find(tab => !tab.done && tab.label !== 'Submit')?.label || '',
      question: question.slice(0, 1000),
      detail,
      multi,
      tabs,
      choices: [...choices, ...(multi || tabs.length ? [{ id: 'next', key: 'Tab', label: 'Next', next: true }] : [])],
    };
  }
  const lastRows = value => {
    const lines = stripTerminalControls(String(value || '').split(/\x1b\[(?:2|3)J/u).at(-1)).split('\n').map(line => line.replace(/\s+$/u, ''));
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    return lines.slice(-44);
  };
  const TOP_RULE = /^\s*▔{20,}\s*$/u;
  // The person's own input row: "❯ …" right under a rule.
  const inputRow = (tail, from) => tail.some((line, row) => row > from && row > 0 && /^\s*[❯›](?:\s|$)/u.test(line) && RULE_ROW.test(tail[row - 1]));
  const plain = lines => lines.map(line => line.trim()).filter(Boolean).join('\n').slice(0, 2000);

  // A menu without numbers (another account's session, a custom API key): the
  // row with "❯" and the rows lined up with its label, last on the terminal.
  // Nothing is typed into it: arrows move the mark, Enter takes the marked row.
  function detectMenuPrompt(value) {
    const tail = lastRows(value);
    let at = -1;
    for (let row = tail.length - 1; row >= 0 && at < 0; row--) if (/^\s*❯\s+\S/u.test(tail[row])) at = row;
    if (at < 1 || RULE_ROW.test(tail[at - 1]) || CHOICE_ROW.test(tail[at])) return null;
    const column = tail[at].replace('❯', ' ').search(/\S/u);
    const option = line => Boolean(line) && line.search(/\S/u) === column;
    let first = at, last = at;
    while (first > 0 && option(tail[first - 1])) first--;
    while (last < tail.length - 1 && option(tail[last + 1])) last++;
    const rest = tail.slice(last + 1).filter(line => line.trim());
    if (last - first < 1 || last - first > 11 || rest.length > 2 || rest.some(line => RULE_ROW.test(line))) return null;
    let top = -1;
    for (let row = first - 1; row >= 0 && first - row <= 24 && top < 0; row--) if (TOP_RULE.test(tail[row]) || RULE_ROW.test(tail[row])) top = row;
    const footer = rest.some(line => /Enter to (?:confirm|select|continue)|Esc to (?:cancel|exit|go back)/iu.test(line));
    if (!footer && !(top >= 0 && TOP_RULE.test(tail[top]))) return null;
    const body = plain(tail.slice(top >= 0 ? top + 1 : Math.max(0, first - 8), first));
    if (!body) return null;
    const choices = tail.slice(first, last + 1).map((line, index) => ({ id: String(index + 1), label: line.replace('❯', ' ').trim().slice(0, 200), description: '', steps: index - (at - first), ...(index === at - first ? { current: true } : {}) }));
    return { kind: 'menu', fingerprint: `menu:${body}|${choices.map(choice => choice.label).join('|')}`.slice(0, 900), title: '', question: body, detail: '', multi: false, tabs: [], choices };
  }

  // Claude's sign-in: an address to open and a box for the code it gives back.
  const SIGN_IN_HOSTS = /^https:\/\/(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\//u;
  function detectCodePrompt(value) {
    const tail = lastRows(value), at = tail.findLastIndex(line => /Paste code here if prompted/u.test(line));
    if (at < 0 || tail.length - at > 12 || inputRow(tail, at)) return null;
    let url = '';
    const from = tail.findLastIndex((line, row) => row < at && /https:\/\//u.test(line));
    if (from >= 0) {
      url = tail[from].trim().replace(/^.*?(https:\/\/)/u, '$1');
      for (let row = from + 1; row < at && /^\s*[A-Za-z0-9%&=_.~+/?#:-]+$/u.test(tail[row]); row++) url += tail[row].trim();
    }
    return { kind: 'code', fingerprint: 'code:sign-in', title: '', question: '', detail: '', url: SIGN_IN_HOSTS.test(url) ? url : '', multi: false, tabs: [], choices: [] };
  }

  // Claude's sign-in that went through ("Login" · "Logged in as …" · "✔ Login
  // successful. Press Enter to continue"): Enter is its only answer, so the
  // app gives it (src/terminalCollaboration.js) and the chat shows no card.
  function detectContinuePrompt(value) {
    const tail = lastRows(value), at = tail.findLastIndex(line => /Login successful\./u.test(line));
    if (at < 0 || tail.length - at > 6 || inputRow(tail, at)) return null;
    if (!/Login successful\.\s*Press Enter to continue/u.test(tail.slice(at, at + 2).map(line => line.trim()).join(' '))) return null;
    return { kind: 'continue', fingerprint: 'continue:login', title: '', question: '', detail: '', multi: false, tabs: [], choices: [{ id: 'continue', key: 'Enter', label: 'Continue' }] };
  }

  // Any other panel Claude opens over its input box (a top rule of "▔" and no
  // input row under it): shown as it is, answered in the terminal.
  function detectPanelPrompt(value) {
    const tail = lastRows(value), top = tail.findLastIndex(line => TOP_RULE.test(line));
    if (top < 0 || inputRow(tail, top)) return null;
    const body = plain(tail.slice(top + 1));
    return body ? { kind: 'panel', fingerprint: `panel:${body}`.slice(0, 900), title: '', question: body, detail: '', multi: false, tabs: [], choices: [] } : null;
  }
  function detectDialogPrompt(value) {
    return detectChoicePrompt(value) || detectMenuPrompt(value) || detectCodePrompt(value) || detectContinuePrompt(value) || detectPanelPrompt(value);
  }
  // What a chat pane shows and answers: Codex's edit approval or a dialog in the terminal.
  function detectChatPrompt(value) {
    return detectCodexEditApproval(value) || detectDialogPrompt(value);
  }

  function normalizePromptResolution(value) {
    const raw = value && typeof value === 'object' ? value : {};
    const sessionId = String(raw.sessionId || '').trim().slice(0, 512);
    const terminalId = String(raw.terminalId || '').trim().slice(0, 512);
    const targetId = String(raw.targetId || '').trim().slice(0, 512);
    const fingerprint = String(raw.fingerprint || '').trim().slice(0, 1_000);
    if (!sessionId || !terminalId || !targetId || targetId !== terminalId || !fingerprint) return null;
    return {
      sessionId,
      terminalId,
      targetId,
      fingerprint,
      choiceId: String(raw.choiceId || '').trim().slice(0, 120),
      requiresText: raw.requiresText === true,
    };
  }

  function applyPromptResolution(pendingPrompts, promptDismissals, value) {
    const resolution = normalizePromptResolution(value);
    if (!resolution || !(pendingPrompts instanceof Map) || !(promptDismissals instanceof Map)) {
      return { ok: false, changed: false, requiresText: false };
    }
    const pending = pendingPrompts.get(resolution.sessionId) || null;
    const matches = Boolean(pending
      && String(pending.fingerprint || '') === resolution.fingerprint
      && String(pending.target?.id || '') === resolution.targetId
      && String(pending.target?.terminalId || '') === resolution.terminalId);
    promptDismissals.set(resolution.targetId, resolution.fingerprint);
    if (matches) pendingPrompts.delete(resolution.sessionId);
    return { ok: true, changed: matches, ...resolution };
  }

  function reconcilePromptDismissals(promptDismissals, observedTargets) {
    if (!(promptDismissals instanceof Map) || !(observedTargets instanceof Map)) return 0;
    let removed = 0;
    for (const [targetId, fingerprint] of [...promptDismissals]) {
      if (!observedTargets.has(targetId)) continue;
      if (observedTargets.get(targetId) === fingerprint) continue;
      promptDismissals.delete(targetId);
      removed += 1;
    }
    return removed;
  }

  function pruneMissingPromptTargets(promptDismissals, liveTargetIds) {
    if (!(promptDismissals instanceof Map) || !(liveTargetIds instanceof Set)) return 0;
    let removed = 0;
    for (const targetId of [...promptDismissals.keys()]) {
      if (liveTargetIds.has(targetId)) continue;
      promptDismissals.delete(targetId);
      removed += 1;
    }
    return removed;
  }

  return {
    applyPromptResolution,
    detectChatPrompt,
    detectChoicePrompt,
    detectDialogPrompt,
    detectCodexEditApproval,
    detectPendingPrompt,
    normalizePromptResolution,
    pruneMissingPromptTargets,
    reconcilePromptDismissals,
    stripTerminalControls,
  };
});
