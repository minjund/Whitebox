'use strict';
// Chat pane text: escaped Markdown with nested lists, numbering kept across
// blank lines, quotes, rules, web links (http and https) only; Paseo-style turns and work labels.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const esc = value => String(value ?? '').replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const root = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null };
const sandbox = { window: {}, setInterval() {}, requestAnimationFrame() {}, crypto: { randomUUID: () => 'x' } };
vm.createContext(sandbox);
for (const file of ['chat-render.js', 'chat-controls.js', 'usage-gauges.js', 'chat-accounts.js', 'chat-account-switch.js', 'chat-policy.js', 'terminal-chat.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../renderer', file), 'utf8'), sandbox);
const chat = sandbox.window.WhiteboxTerminalChat({ root, api: {}, t: value => value, esc, session: () => null, member: () => null, panes: () => new Map(), visibleIds: () => [] });

const nested = chat.markdown('- 원인\n  - 하위 항목\n  - https://github.com/minjund/Whitebox/pull/191\n- 다음');
assert.equal(nested, '<ul><li>원인<ul><li>하위 항목</li><li><a href="https://github.com/minjund/Whitebox/pull/191" data-chat-link>https://github.com/minjund/Whitebox/pull/191</a></li></ul></li><li>다음</li></ul>');
assert.equal(chat.markdown('1. 첫째\n\n2. 둘째'), '<ol><li>첫째</li><li>둘째</li></ol>', 'a blank line between items keeps one numbered list');
assert.equal(chat.markdown('설명\n\n3. 셋째'), '<p>설명</p><ol start="3"><li>셋째</li></ol>', 'a list that starts later keeps its number');
assert.equal(chat.markdown('> 인용\n\n---'), '<blockquote>인용</blockquote><hr>');
assert.equal(chat.markdown('[링크](javascript:void) http://a.test `https://b.test` `npm run dev`'), '<p>링크 <a href="http://a.test" data-chat-link>http://a.test</a> <a href="https://b.test" data-chat-link><code>https://b.test</code></a> <code>npm run dev</code></p>', 'web addresses (http too: a local dev server) become links, in backticks too; other schemes and code stay text');
assert.equal(chat.markdown('`http://localhost:5173/`'), '<p><a href="http://localhost:5173/" data-chat-link><code>http://localhost:5173/</code></a></p>');
assert.equal(chat.markdown('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>', 'HTML is escaped');
assert.equal(chat.markdown('| a | b |\n|---|---|\n| 1 | 2 |'), '<div class="wb-chat-table"><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table></div>');

// Paseo-style turns and work labels.
const turns = chat.turnsOf([
  { id: 'u1', role: 'user', text: '고쳐줘' },
  { id: 't1', role: 'tool', title: 'Read', text: '{"file_path":"/a.js"}' },
  { id: 't2', role: 'tool', title: 'Bash', text: 'npm test' },
  { id: 'a1', role: 'assistant', text: '확인할게요' },
  { id: 'a2', role: 'assistant', text: '확인할게요' },
  { id: 't3', role: 'tool', title: 'Edit', text: '{"file_path":"/a.js","old_string":"x"}' },
  { id: 'a3', role: 'assistant', text: '고쳤어요' },
  { id: 'u2', role: 'user', text: '다음' },
]);
assert.equal(turns.length, 2, 'each request starts a turn');
assert.deepEqual([...turns[0].rows].map(row => row.id), ['t1', 't2', 'a1', 't3', 'a3'], 'a repeated answer record in one turn is dropped');
assert.equal(chat.workLabel(turns[0].rows.filter(row => row.role === 'tool')), '파일 1개 편집 · 명령 1개 실행 · 파일 1개 읽음', 'work is summarised like Paseo\'s overview label');
assert.equal(chat.toolDetail({ text: '{"command":"git status\\nmore"}' }), 'git status', 'the command of a shell call');
assert.equal(chat.toolDetail({ text: '{"file_path":"/x/y.md"}' }), '/x/y.md', 'the file of a read call');
assert.equal(chat.toolDetail({ text: 'plain first line\nsecond' }), 'plain first line');
// Codex rows: older direct calls and code-mode calls split by the parser share these shapes.
const codexTools = [
  { id: 'c1', role: 'tool', title: 'exec_command', text: '{"cmd":"npm test","workdir":"/p","yield_time_ms":1000}' },
  { id: 'c2', role: 'tool', title: 'write_stdin', text: '{"session_id":3,"chars":""}' },
  { id: 'c3', role: 'tool', title: 'wait', text: '{"cell_id":"3","yield_time_ms":1000}' },
  { id: 'c4', role: 'tool', title: 'apply_patch', text: '*** Begin Patch\n*** Update File: /p/a.js\n@@\n-x\n+y\n*** Delete File: /p/b.js\n*** End Patch' },
];
assert.equal(chat.toolDetail(codexTools[0]), 'npm test', 'the cmd of a Codex exec_command call');
assert.equal(chat.toolDetail(codexTools[3]), '/p/a.js, /p/b.js', 'a patch names its files, not "*** Begin Patch"');
assert.equal(chat.toolDetail(codexTools[1]), '', 'polling a running command has no detail');
assert.equal(chat.workLabel(codexTools), '파일 2개 편집 · 명령 1개 실행', 'a patch counts each file; polling is not counted as a command or another tool');
const pollOnly = sandbox.window.WhiteboxChatRender({ t: value => value, esc }).rowsHtml('poll', [codexTools[1], codexTools[2]]);
assert.match(pollOnly, /wb-chat-badge-label">작업 자세히 보기</u, 'a row of only polling still has a label');
// Messenger layout: the request stays a right bubble; the AI's rows share one left bubble under its name.
const render = sandbox.window.WhiteboxChatRender({ t: value => value, esc });
const bubbleTurn = render.turnHtml('layout', turns[0], false, 'Claude');
assert.match(bubbleTurn, /^<section class="wb-chat-turn"><div class="wb-chat-msg is-user">[\s\S]*<div class="wb-chat-ai"><div class="wb-chat-sender">Claude<\/div><div class="wb-chat-ai-bubble">/u);
assert.equal(render.turnHtml('layout', { user: turns[1].user, rows: [] }, true, 'Claude').includes('wb-chat-ai'), false, 'a request with no answer yet has no empty AI bubble');
assert.equal(render.turnHtml('layout', turns[0], false, '<b>').includes('<b>'), false, 'the AI name is escaped');

// A message Claude took in mid-turn (a queued_command attachment) shows where Claude read it.
{
  const os = require('node:os');
  const { claudeQueued, mergeQueued } = require('../../src/terminalConversation');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-queued-'));
  const file = path.join(dir, 'log.jsonl');
  const rows = [
    { type: 'user', uuid: 'u', timestamp: '2026-11-26T10:00:00Z', message: { role: 'user', content: '첫 요청' } },
    { type: 'user', uuid: 'r', timestamp: '2026-11-26T10:00:20Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } },
    // Written where Claude took it in, stamped with the time it was typed.
    { type: 'attachment', uuid: 'q1', timestamp: '2026-11-26T10:00:05Z', attachment: { type: 'queued_command', prompt: '이것도 해줘', commandMode: 'prompt', origin: { kind: 'human' } } },
    { type: 'attachment', uuid: 'q2', timestamp: '2026-11-26T10:00:06Z', attachment: { type: 'queued_command', prompt: '<task-notification>done</task-notification>', commandMode: 'task-notification', origin: { kind: 'task-notification' } } },
    { type: 'attachment', uuid: 'q3', timestamp: '2026-11-26T10:00:07Z', isSidechain: true, attachment: { type: 'queued_command', prompt: 'subagent', commandMode: 'prompt' } },
  ];
  fs.writeFileSync(file, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
  try {
    const queued = claudeQueued(file, 0, fs.statSync(file).size);
    assert.deepEqual(queued.map(row => [row.id, row.role, row.text]), [['queued:q1', 'user', '이것도 해줘']], 'only human messages, never notifications or subagents');
    const merged = mergeQueued([
      { id: 'a', role: 'tool', text: 'sleep', timestamp: '2026-11-26T10:00:03Z' },
      { id: 'b', role: 'assistant', text: '반영했어요', timestamp: '2026-11-26T10:00:21Z' },
    ], queued);
    assert.deepEqual(merged.map(row => row.id), ['a', 'queued:q1', 'b'], 'placed where Claude took it in, not when it was typed');
    const { cleanUserText } = require('../../src/terminalConversation');
    assert.equal(cleanUserText('The user sent a new message while you were working:\n이것도 해줘\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn.'), '이것도 해줘', 'newer Claude wraps it in the next user row: only the message is shown');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// What the AI says while it works is a note; its answer is not.
const step = (id, role, text) => ({ id, role, text, title: role === 'tool' ? 'Bash' : '' });
const notesIn = html => (html.match(/is-note/gu) || []).length;
const steps = [step('n1', 'assistant', '로그를 볼게요'), step('x1', 'tool', 'ls'), step('n2', 'assistant', '원인을 찾았어요'), step('x2', 'tool', 'pwd')];
assert.equal(notesIn(render.turnHtml('notes', { user: turns[0].user, rows: steps }, true, 'Claude')), 2, 'while it works every line with a step after it is a note');
const answering = render.turnHtml('notes', { user: turns[0].user, rows: [...steps, step('a', 'assistant', '고쳤어요')] }, true, 'Claude');
assert.equal(notesIn(answering), 2); assert(/is-answer[^>]*>.*고쳤어요/u.test(answering), 'the last words stand apart as the answer');
// A finished turn keeps what the AI said on the way (2026-12-07: they were cut when the answer came).
const finished = render.turnHtml('notes', { user: turns[0].user, rows: [...steps, step('a', 'assistant', '고쳤어요')] }, false, 'Claude');
assert.equal(notesIn(finished), 2); assert(finished.includes('로그를 볼게요') && finished.includes('원인을 찾았어요') && /is-answer[^>]*>.*고쳤어요/u.test(finished), 'a finished turn keeps its notes, the answer stands apart');
assert(!finished.includes('is-turn'), 'no fold over the whole turn');
const longNote = render.turnHtml('notes', { user: turns[0].user, rows: [step('long', 'assistant', '가'.repeat(200)), step('x3', 'tool', 'ls')] }, true, 'Claude');
assert(longNote.includes('가'.repeat(200)) && !longNote.includes('is-clamped') && !longNote.includes('data-chat-toggle="note:long"'), 'a long note shows whole');
// A message sent from the chat stays until the conversation shows it, however long Claude holds it.
const sentAt = Date.now() - 20 * 60 * 1000, item = more => ({ state: 'sent', text: '이것도 해줘', at: sentAt, sentAt, job: { midTurn: true, state: 'running' }, ...more });
assert.equal(chat.gone(item(), { waiting: [] }, []), false, 'its delivery still runs after 20 minutes');
assert.equal(chat.gone(item({ job: { midTurn: false, state: 'completed' } }), { waiting: [{ text: '이것도  해줘' }] }, []), false, 'Claude still holds it');
assert.equal(chat.gone(item({ job: { midTurn: false, state: 'completed' } }), { waiting: [] }, []), true, 'finished and nowhere left');
assert.equal(chat.gone(item(), { waiting: [] }, [{ text: '이것도 해줘', timestamp: new Date().toISOString() }]), true, 'shown in the conversation');
assert.equal(chat.gone(item({ text: '봐줘\n/Users/me/a.png' }), { waiting: [] }, []), true, 'an image is recorded in other words');
assert.equal(chat.gone(item({ state: 'failed' }), { waiting: [] }, []), false);
// 2026-12-07: a send reported as failed that reached the AI anyway showed twice (and "다시 보내기" sent it again).
const shownNow = [{ text: '이것도 해줘', timestamp: new Date().toISOString() }];
assert.equal(chat.gone(item({ state: 'failed', tried: true }), { waiting: [] }, shownNow), true, 'a failed send the conversation shows was delivered');
assert.equal(chat.gone(item({ state: 'failed', tried: true }), { waiting: [{ text: '이것도 해줘' }] }, []), true, 'a failed send the AI holds was delivered');
assert.equal(chat.gone(item({ state: 'failed', tried: true }), { waiting: [] }, []), false, 'a failed send shown nowhere stays to be sent again');
assert.equal(chat.gone(item({ state: 'failed' }), { waiting: [] }, shownNow), false, 'one never tried (the AI changed) is not taken for delivered');
console.log('PASS chat Markdown and turns: nested lists, kept numbering, quotes and rules, web-only links, escaped HTML, tables, Paseo-style turns, work labels and tool details, messenger bubbles, mid-turn messages from the Claude log');
