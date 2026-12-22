'use strict';
// A chat message sent with an image: the chat sends the text and the image's
// path; Claude logs it as "[Image #9]text", and while it works as a
// queued_command whose prompt is a list of parts. Both must be known as the
// message the chat sent, or it shows twice and stays "AI가 틈이 나면 읽어요".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { claudeQueuedFrom } = require('../../src/terminalConversation');
const render = require('../../renderer/chat-render.js')({ t: value => value, esc: value => String(value) });

const sent = '이런게 너무 복잡한거야 이럴필요까지 있어?\n/Users/me/Library/Application Support/Whitebox/chat-attachments/image-07c9d323.png';
assert.ok(render.sameMessage(sent, '[Image #9]이런게 너무 복잡한거야 이럴필요까지 있어?'), 'the path line is the [Image #N] mark');
assert.ok(render.sameMessage(sent, '[Image #10] 이런게 너무 복잡한거야 이럴필요까지 있어?\n[Image: source: /Users/me/x.png]'));
assert.ok(render.sameMessage('hello\nC:\\Users\\me\\shot.jpeg', '[Image #1]hello'), 'a Windows path');
assert.ok(render.sameMessage('two\n/a/one.png\n/a/two.webp', '[Image #1][Image #2]two'));
assert.ok(render.sameMessage('  same   words ', 'same words'), 'spacing still does not matter');
assert.ok(!render.sameMessage(sent, '[Image #9]다른 말'), 'other words are another message');
assert.ok(!render.sameMessage('see /a/b.png please', 'see please'), 'a path inside a sentence is part of the words');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-image-queued-'));
try {
  const file = path.join(dir, 'log.jsonl');
  const rows = [
    { type: 'assistant', timestamp: '2026-12-22T01:25:56.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'working' }] } },
    { type: 'attachment', uuid: 'q1', timestamp: '2026-12-22T01:25:58.028Z', isSidechain: false,
      attachment: { type: 'queued_command', prompt: [{ type: 'text', text: '[Image #9]이런게 너무 복잡한거야 이럴필요까지 있어?' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }] } },
    { type: 'attachment', uuid: 'q2', timestamp: '2026-12-22T01:26:00.000Z', isSidechain: false, attachment: { type: 'queued_command', prompt: 'plain words' } },
    { type: 'attachment', uuid: 'q3', timestamp: '2026-12-22T01:26:01.000Z', isSidechain: false, attachment: { type: 'queued_command', prompt: [{ type: 'image', source: {} }] } },
  ];
  fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const queued = claudeQueuedFrom(file, 0, fs.statSync(file).size).rows;
  assert.deepEqual(queued.map(row => row.text), ['[Image #9]이런게 너무 복잡한거야 이럴필요까지 있어?', 'plain words'], 'an image message taken in mid-turn is in the chat; a part list with no words is not');
  assert.ok(render.sameMessage(sent, queued[0].text));
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

console.log('chat-image-match: ok');
