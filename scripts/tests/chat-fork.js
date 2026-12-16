'use strict';
// Claude (2.1.34x) sometimes goes on in a new transcript that starts with a
// copy of the one it wrote before: after /login, and in the middle of work
// after a tool result. The new file names the old one in a "derived-from" row
// ("via": "fork" or "branch") and repeats its rows with the same uuids. That
// is the same conversation: the chat shows no "새 대화" divider there and no
// row twice. A /clear (via "clear") still starts a new conversation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalConversation } = require('../../src/terminalConversation');
const { TerminalLogHistory } = require('../../src/terminalLogHistory');

function turns(label, sessionId, count, from = 0) {
  const rows = [];
  for (let index = from; index < from + count; index += 1) {
    const at = new Date(Date.UTC(2026, 11, 16, 0, 0, index * 2)).toISOString();
    const next = new Date(Date.UTC(2026, 11, 16, 0, 0, index * 2 + 1)).toISOString();
    rows.push({ type: 'user', uuid: `${label}-u${index}`, sessionId, cwd: '/tmp/project', timestamp: at, message: { role: 'user', content: `${label} 요청 ${index}` } });
    rows.push({ type: 'assistant', uuid: `${label}-a${index}`, requestId: `${label}-req${index}`, sessionId, cwd: '/tmp/project', timestamp: next,
      message: { id: `${label}-msg${index}`, role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: `${label} 답 ${index}` }], usage: { input_tokens: 1, output_tokens: 1 } } });
  }
  return rows;
}
const write = (file, rows) => fs.writeFileSync(file, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
const derived = (sessionId, sessions) => ({ type: 'derived-from', v: 1, sessionId, sessions });

async function readAll(reader, live) {
  const latest = await reader.read({ id: live.id, creationId: live.creationId, limit: 150 });
  let rows = latest.messages, cursor = latest.older;
  for (let calls = 0; cursor; calls += 1) {
    assert.ok(calls < 40, 'reading back ends');
    const page = await reader.older({ id: live.id, creationId: live.creationId, cursor, limit: 150 });
    rows = [...page.messages, ...rows]; cursor = page.older;
  }
  return rows;
}

function setup(dir, name) {
  const live = { id: `terminal:${name}`, creationId: `workspace:${name}`, pid: 10, status: 'running' };
  const state = { current: '' };
  const logs = new TerminalLogHistory({ file: path.join(dir, `${name}-logs.json`), saveDelayMs: 10 });
  const reader = new TerminalConversation({
    manager: () => ({ get: async id => (id === live.id ? live : null) }),
    monitor: { scan: () => ({ available: true, processes: [{ pid: 20, ancestorPids: [10], provider: 'claude' }] }) },
    completion: { observe: async () => ({ available: true, state: 'working', source: { file: state.current } }) },
    logs, tailBytes: 8 * 1024, liveMaxBytes: 16 * 1024, pageBytes: 8 * 1024,
  });
  return { live, state, reader };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-fork-'));
  try {
    const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
    const D = '44444444-4444-4444-8444-444444444444';
    const a = path.join(dir, `${A}.jsonl`), b = path.join(dir, `${B}.jsonl`), c = path.join(dir, `${C}.jsonl`), d = path.join(dir, `${D}.jsonl`);
    // D: the conversation before a /clear. A: after it (Claude names D via "clear").
    write(d, turns('d', D, 5));
    const aRows = [derived(A, [{ type: 'claude_code_session', id: D, via: 'clear' }]), ...turns('a', A, 40)];
    write(a, aRows);
    // B: Claude goes on in a copy of A (a "branch" after /login), then works on.
    write(b, [...aRows.map(row => ({ ...row, sessionId: B })), derived(B, [{ type: 'claude_code_session', id: D, via: 'clear' }, { type: 'claude_code_session', id: A, via: 'branch' }]), ...turns('b', B, 30, 40)]);
    // C: a "fork" of B in the middle of work, with its derived-from row written
    // after the copied rows (as Claude does), then more work.
    const bRows = fs.readFileSync(b, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    write(c, [...bRows.filter(row => row.type !== 'derived-from').map(row => ({ ...row, sessionId: C })),
      derived(C, [{ type: 'claude_code_session', id: D, via: 'clear' }, { type: 'claude_code_session', id: A, via: 'branch' }, { type: 'claude_code_session', id: B, via: 'fork' }]), ...turns('c', C, 20, 70)]);

    const { live, state, reader } = setup(dir, 'fork');
    for (const file of [d, a, b, c]) { state.current = file; await reader.read({ id: live.id, creationId: live.creationId }); }
    const rows = await readAll(reader, live);
    const dividers = rows.filter(row => row.role === 'divider');
    assert.equal(dividers.length, 1, `only the /clear draws a divider, not the branch or the fork (${dividers.length})`);
    const texts = rows.filter(row => row.role !== 'divider').map(row => row.text);
    const expected = [];
    for (let index = 0; index < 5; index += 1) expected.push(`d 요청 ${index}`, `d 답 ${index}`);
    for (let index = 0; index < 40; index += 1) expected.push(`a 요청 ${index}`, `a 답 ${index}`);
    for (let index = 40; index < 70; index += 1) expected.push(`b 요청 ${index}`, `b 답 ${index}`);
    for (let index = 70; index < 90; index += 1) expected.push(`c 요청 ${index}`, `c 답 ${index}`);
    assert.deepEqual(texts, expected, 'every row once, oldest first, across the copies');
    assert.equal(rows[rows.findIndex(row => row.role === 'divider') + 1].text, 'a 요청 0', 'the divider stands where /clear started a new conversation');

    // A file seen again after its copy (a resumed older conversation) is the
    // newest one: it is read, not dropped as copied.
    state.current = b; await reader.read({ id: live.id, creationId: live.creationId });
    const back = await readAll(reader, live);
    assert.equal(back.filter(row => row.role !== 'divider').at(-1).text, 'b 답 69', 'the file in use is read even when a later copy exists');
    console.log('PASS chat fork: a Claude transcript continued in a copy (branch, fork) shows no divider and no row twice; /clear keeps its divider; the file in use is always read');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exit(1); });
