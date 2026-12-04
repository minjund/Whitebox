'use strict';
// The live part of a chat scans only the lines Claude added since the last read
// for messages typed while it worked. That scan, carried from read to read, must
// equal a scan of the whole part every time: whatever the write sizes, with a
// line written in pieces, multi-byte text cut mid-character, and a part that
// starts inside a line.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalConversation, claudeQueued, claudeQueuedFrom } = require('../../src/terminalConversation');

function transcript(turns) {
  const rows = [];
  for (let index = 0; index < turns; index += 1) {
    const at = second => new Date(Date.UTC(2026, 11, 3, 0, 0, index * 4 + second)).toISOString();
    rows.push({ type: 'user', uuid: `u${index}`, sessionId: 's', cwd: '/tmp/project', timestamp: at(0), message: { role: 'user', content: `요청 ${index} ${'가'.repeat(index % 7 * 9)}` } });
    if (index % 3 === 1) {
      rows.push({ type: 'attachment', uuid: `q${index}`, sessionId: 's', timestamp: at(1), attachment: { type: 'queued_command', prompt: `작업 중에 보낸 말 ${index} ${'다'.repeat(index % 5 * 7)}`, origin: { kind: 'human' }, commandMode: 'prompt' } });
    }
    if (index % 5 === 2) {
      // Recorded with an earlier time than the turn it lands in: placed at the latest time before it.
      rows.push({ type: 'attachment', uuid: `old${index}`, sessionId: 's', timestamp: new Date(Date.UTC(2026, 11, 2)).toISOString(), attachment: { type: 'queued_command', prompt: `일찍 친 말 ${index}`, origin: { kind: 'human' }, commandMode: 'prompt' } });
    }
    rows.push({ type: 'assistant', uuid: `a${index}`, requestId: `r${index}`, sessionId: 's', cwd: '/tmp/project', timestamp: at(2),
      message: { id: `m${index}`, role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: `답 ${index} ${'나'.repeat(30 + index % 11 * 5)}` }], usage: { input_tokens: 1, output_tokens: 1 } } });
  }
  return Buffer.from(rows.map(row => JSON.stringify(row)).join('\n') + '\n', 'utf8');
}

let seed = 7;
const random = limit => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % limit; };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-queued-carry-'));
try {
  const full = transcript(60);
  for (const anchorAt of [0, 1, 977, Math.floor(full.length / 3)]) {
    const file = path.join(dir, `log-${anchorAt}.jsonl`);
    fs.writeFileSync(file, '');
    let written = 0, carry = null, checks = 0, carried = 0;
    while (written < full.length) {
      // Pieces of 1 byte to 700 bytes: lines, and characters, are cut anywhere.
      const next = Math.min(full.length, written + 1 + random(700));
      fs.appendFileSync(file, full.subarray(written, next));
      written = next;
      if (written <= anchorAt) continue;
      const result = claudeQueuedFrom(file, anchorAt, written, carry);
      assert.deepEqual(result.rows, claudeQueued(file, anchorAt, written), `queued rows at ${written} bytes from ${anchorAt}`);
      if (carry && carry.scanned > anchorAt) carried += 1;
      carry = result.carry;
      checks += 1;
    }
    assert.ok(checks > 20 && carried > 10, `the carried scan ran (${checks} reads, ${carried} carried)`);
    assert.ok(claudeQueued(file, anchorAt, full.length).length >= 15, 'the log holds queued messages');
  }
  console.log('PASS a carried queued-message scan equals a full scan for every write size and part start');

  // Through the chat's live part: every read equals a fresh reader's read.
  const file = path.join(dir, 'live.jsonl');
  fs.writeFileSync(file, '');
  const reader = new TerminalConversation({ tailBytes: 6000, liveMaxBytes: 12000 });
  let written = 0, reads = 0;
  while (written < full.length) {
    const next = Math.min(full.length, written + 200 + random(1500));
    fs.appendFileSync(file, full.subarray(written, next));
    written = next;
    const stat = fs.statSync(file);
    const live = reader.live('claude', file, stat);
    const fresh = new TerminalConversation({ tailBytes: 6000, liveMaxBytes: 12000 });
    fresh.cache.set(file, { key: '', size: live.size, anchor: live.anchor, rows: [], queued: null });
    assert.deepEqual(live.rows, fresh.live('claude', file, stat).rows, `live rows at ${written} bytes`);
    reads += 1;
  }
  assert.ok(reads > 10);
    // Messages Claude has not taken in yet, scanned in one go or carried on.
  const { claudeWaitingFrom, waitingRows } = require('../../src/terminalConversation');
  const op = (operation, second, content) => JSON.stringify({ type: 'queue-operation', operation, timestamp: new Date(Date.UTC(2026, 11, 4, 0, 0, second)).toISOString(), sessionId: 's', ...(content === undefined ? {} : { content }) });
  const list = [op('enqueue', 1, '첫째'), op('enqueue', 2, '<task-notification>x</task-notification>'), op('enqueue', 3, '둘째 "queue-operation"'), op('dequeue', 4), op('enqueue', 5, '<pasted_content id="a">긴 글</pasted_content>'),
    op('remove', 6, '<task-notification>x</task-notification>'), op('enqueue', 7, '되돌린 말'), op('popAll', 8, '되돌린 말'), op('enqueue', 9), op('remove', 10, '없는 말')];
  const log = path.join(dir, 'waiting.jsonl'), texts = queue => waitingRows(queue, 0).map(row => row.text);
  fs.writeFileSync(log, list.join('\n') + '\n');
  const size = fs.statSync(log).size, once = claudeWaitingFrom(log, 0, size);
  assert.deepEqual(texts(once.queue), ['둘째 "queue-operation"', '긴 글'], 'only what the person typed and Claude still holds');
  let step = null;
  for (let end = 1; end <= size; end += 37) step = claudeWaitingFrom(log, 0, end, step);
  assert.deepEqual(claudeWaitingFrom(log, 0, size, step), once, 'carried in pieces equals one scan');
  assert.deepEqual(waitingRows(once.queue, Date.UTC(2026, 11, 4, 0, 0, 4)).map(row => row.text), ['긴 글'], 'what an earlier run of the AI left is not shown');
  assert.deepEqual(texts(claudeWaitingFrom(log, 0, fs.statSync(log).size, null).queue.concat({ content: '[SYSTEM NOTIFICATION] x', timestamp: '' })), ['둘째 "queue-operation"', '긴 글']);
  console.log('PASS the live part reads the same rows as a fresh read as the log grows');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
