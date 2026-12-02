'use strict';
// A chat reads back to the first conversation in its terminal: the latest part
// first, then earlier parts of the transcript a few megabytes at a time, then
// the transcripts the terminal used before (/clear, a restarted AI) behind a
// divider. Real Claude rows through the real parser; small part sizes force
// many parts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalConversation, decodeCursor } = require('../../src/terminalConversation');
const { TerminalLogHistory } = require('../../src/terminalLogHistory');
const { readJsonLines } = require('../../src/agentMonitor/sessionFiles');

function claudeLog(file, label, turns, from = 0) {
  const rows = [];
  for (let index = 0; index < turns; index += 1) {
    const at = new Date(Date.UTC(2026, 11, 1, 0, 0, from + index * 2)).toISOString();
    const next = new Date(Date.UTC(2026, 11, 1, 0, 0, from + index * 2 + 1)).toISOString();
    rows.push({ type: 'user', uuid: `${label}-u${index}`, sessionId: label, cwd: '/tmp/project', timestamp: at, message: { role: 'user', content: `${label} 요청 ${index} ${'가'.repeat(40)}` } });
    rows.push({ type: 'assistant', uuid: `${label}-a${index}`, requestId: `${label}-req${index}`, sessionId: label, cwd: '/tmp/project', timestamp: next,
      message: { id: `${label}-msg${index}`, role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: `${label} 답 ${index} ${'나'.repeat(120)}` }], usage: { input_tokens: 1, output_tokens: 1 } } });
  }
  fs.writeFileSync(file, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-history-'));
  try {
    // A ranged read: adjacent ranges share no line and lose none, whatever the cut.
    {
      const file = path.join(dir, 'ranges.jsonl');
      claudeLog(file, 'r', 40);
      const size = fs.statSync(file).size, whole = readJsonLines(file, 1 << 24, { fromStart: true }).rows.map(row => row.uuid);
      for (const cut of [1, 517, Math.floor(size / 3), Math.floor(size / 2) + 7, size - 3]) {
        const left = readJsonLines(file, 1 << 24, { range: { start: 0, end: cut } }).rows.map(row => row.uuid);
        const right = readJsonLines(file, 1 << 24, { range: { start: cut, end: size } }).rows.map(row => row.uuid);
        assert.deepEqual([...left, ...right], whole, `cut at ${cut}`);
      }
    }

    const first = path.join(dir, 'first.jsonl'), second = path.join(dir, 'second.jsonl');
    claudeLog(first, 'first', 30);
    claudeLog(second, 'second', 400, 1000);
    const live = { id: 'terminal:a', creationId: 'workspace:a', pid: 10, status: 'running' };
    let current = first;
    const logs = new TerminalLogHistory({ file: path.join(dir, 'terminal-logs.json'), saveDelayMs: 10 });
    const reader = new TerminalConversation({
      manager: () => ({ get: async id => (id === live.id ? live : null) }),
      monitor: { scan: () => ({ available: true, processes: [{ pid: 20, ancestorPids: [10], provider: 'claude' }] }) },
      completion: { observe: async () => ({ available: true, state: 'idle', source: { file: current } }) },
      logs, tailBytes: 24 * 1024, liveMaxBytes: 48 * 1024, pageBytes: 16 * 1024,
    });
    await reader.read({ id: live.id, creationId: live.creationId });
    // /clear: the same terminal now writes a new transcript.
    current = second;
    const latest = await reader.read({ id: live.id, creationId: live.creationId, limit: 150 });
    assert.equal(latest.messages.length, 150, 'the phone gets the newest 150 rows first');
    assert.equal(latest.messages.at(-1).text.startsWith('second 답 399'), true);
    assert.ok(latest.older && decodeCursor(latest.older), 'and where to read back from');
    assert.deepEqual(logs.files(live.id, live.creationId).map(item => item.file), [first, second], 'the terminal keeps both transcripts in order');

    // Scrolling back to the start, 150 rows at a time.
    let rows = latest.messages, cursor = latest.older, calls = 0;
    while (cursor) {
      const page = await reader.older({ id: live.id, creationId: live.creationId, cursor, limit: 150 });
      assert.ok(page.messages.length > 0 && page.messages.length <= 151, `a page is at most 150 rows and a divider (${page.messages.length})`);
      rows = [...page.messages, ...rows]; cursor = page.older; calls += 1;
      assert.ok(calls < 40, 'reading back ends');
    }
    const texts = rows.filter(row => row.role !== 'divider').map(row => row.text.split(' ').slice(0, 3).join(' '));
    const expected = [];
    for (let index = 0; index < 30; index += 1) expected.push(`first 요청 ${index}`, `first 답 ${index}`);
    for (let index = 0; index < 400; index += 1) expected.push(`second 요청 ${index}`, `second 답 ${index}`);
    assert.deepEqual(texts, expected, 'every row once, oldest first, from the first conversation');
    const dividerAt = rows.findIndex(row => row.role === 'divider');
    assert.equal(rows.filter(row => row.role === 'divider').length, 1, 'one divider between the two transcripts');
    assert.equal(rows[dividerAt - 1].text.startsWith('first 답 29'), true);
    assert.equal(rows[dividerAt + 1].text.startsWith('second 요청 0'), true);
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length, 'ids stay distinct across parts');

    // A reader holding earlier rows asks from its first live row: nothing in between is skipped.
    fs.appendFileSync(second, `${JSON.stringify({ type: 'user', uuid: 'second-late', sessionId: 'second', cwd: '/tmp/project', timestamp: '2026-12-01T01:00:00Z', message: { role: 'user', content: '나중 요청' } })}\n`);
    const fromId = latest.liveFrom;
    const liveCount = latest.messages.length - latest.messages.findIndex(row => row.id === fromId);
    assert.ok(fromId && liveCount > 0 && liveCount < 150, 'a short live part was filled from earlier parts and names its first row');
    const grown = await reader.read({ id: live.id, creationId: live.creationId, limit: 150, from: fromId });
    assert.equal(grown.messages[0].id, fromId, 'starts at the row the reader asked from');
    assert.equal(grown.messages.at(-1).text, '나중 요청');
    assert.equal(grown.messages.length, liveCount + 1);
    const lost = await reader.read({ id: live.id, creationId: live.creationId, limit: 150, from: 'no-such-row' });
    assert.equal(lost.gap, true, 'a row no longer in the live part says so');

    // Bad or foreign cursors read nothing.
    assert.deepEqual((await reader.older({ id: live.id, creationId: live.creationId, cursor: 'x' })).messages, []);
    assert.equal((await reader.older({ id: live.id, creationId: 'workspace:other', cursor: latest.older })).reason, 'session');
    const forged = Buffer.from(JSON.stringify({ h: 'AAAAAAAAAAAAAAAA', e: null, k: -1 })).toString('base64url');
    assert.deepEqual(await reader.older({ id: live.id, creationId: live.creationId, cursor: forged }), { messages: [], older: null }, 'a file the terminal never used is not read');

    logs.flush();
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'terminal-logs.json'), 'utf8'));
    assert.deepEqual(saved.terminals['terminal:a|workspace:a'].files.map(item => item.file), [first, second]);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'terminal-logs.json')).mode & 0o777, 0o600);
    assert.equal(logs.remember({ id: '../x', creationId: 'a', provider: 'claude', file: first }), false);
    assert.equal(logs.remember({ id: 'terminal:b', creationId: 'a', provider: 'claude', file: 'relative.jsonl' }), false);

    // The AI's own log out of sight for a while (Claude rewriting its session
    // file, an idle Codex holding none open): the terminal's last transcript stands in.
    current = '';
    const unseen = await reader.read({ id: live.id, creationId: live.creationId, limit: 150 });
    assert.equal(unseen.available, true, 'a terminal whose AI wrote a transcript before is not "log not found"');
    assert.equal(unseen.messages.at(-1).text, '나중 요청', 'its latest transcript is read');
    assert.deepEqual(logs.files(live.id, live.creationId).map(item => item.file), [first, second], 'a stand-in read is not remembered again');
    const fresh = new TerminalConversation({
      manager: () => ({ get: async id => (id === live.id ? live : null) }),
      monitor: { scan: () => ({ available: true, processes: [{ pid: 20, ancestorPids: [10], provider: 'claude' }] }) },
      completion: { observe: async () => ({ available: false }) },
      logs: new TerminalLogHistory({ file: path.join(dir, 'fresh-logs.json') }),
    });
    assert.equal((await fresh.read({ id: live.id, creationId: live.creationId })).reason, 'log', 'an AI with no transcript at all still says so');

    // The AI runs another AI as a tool (`codex exec`, `claude -p`): the outer one is still the terminal's AI.
    current = second;
    const observed = [];
    const nested = new TerminalConversation({
      manager: () => ({ get: async id => (id === live.id ? live : null) }),
      monitor: { scan: () => ({ available: true, processes: [
        { pid: 20, ancestorPids: [10], provider: 'claude' },
        { pid: 30, ancestorPids: [25, 20, 10], provider: 'codex' },
        { pid: 40, ancestorPids: [35, 20, 10], provider: 'claude' }] }) },
      completion: { observe: async child => { observed.push(child.pid); return { available: true, state: 'working', source: { file: current } }; } },
      logs,
    });
    const busy = await nested.read({ id: live.id, creationId: live.creationId, limit: 150 });
    assert.equal(busy.available, true, 'a child AI does not hide the conversation');
    assert.equal(busy.providerPid, 20, 'messages go to the outer AI, not the tool it runs');
    assert.equal(busy.working, true);
    assert.deepEqual(observed, [20]);
    console.log(`PASS chat history: ranged reads share and lose no line, newest 150 first, ${calls} reads back to the first conversation across /clear with one divider, from-row live reads, foreign cursors refused, list saved 0600; the last transcript stands in while the AI's log is out of sight; an AI running another AI as a tool stays the terminal's AI`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exit(1); });
