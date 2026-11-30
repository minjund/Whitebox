'use strict';
// Files attached in a chat pane are written where the AI can open them: a fresh
// name that keeps a readable stem and the extension, readable by this user only,
// at most 20 MB, and week-old files are cleared on the next save.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { saveChatAttachment, safeName, MAX_BYTES, KEEP_MS } = require('../src/chatAttachments');

const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-chat-attach-')), 'chat-attachments');
const now = Date.UTC(2026, 10, 30);
const first = saveChatAttachment(dir, { name: '로그인 화면 (1).PNG', type: 'image/png', data: new Uint8Array([1, 2, 3]) }, now);
assert.match(path.basename(first.path), /^로그인-화면-1-[0-9a-f]{8}\.png$/u, 'a readable stem and the lower-case extension');
assert.deepEqual([...fs.readFileSync(first.path)], [1, 2, 3]);
if (process.platform !== 'win32') assert.equal(fs.statSync(first.path).mode & 0o777, 0o600, 'readable by this user only');
assert.match(saveChatAttachment(dir, { name: 'clipboard', type: 'image/jpeg', data: new Uint8Array([1]) }, now).path, /clipboard-[0-9a-f]{8}\.jpg$/u, 'a pasted image without a name gets its type\'s extension');
const escaped = saveChatAttachment(dir, { name: '../../etc/passwd', data: new Uint8Array([1]) }, now).path;
assert.equal(path.dirname(escaped), dir, 'a path in the name never leaves the folder');
assert.match(path.basename(escaped), /^passwd-[0-9a-f]{8}$/u, 'only the last name part is kept');
const backslashed = saveChatAttachment(dir, { name: '..\\..\\evil.txt', data: new Uint8Array([1]) }, now).path;
assert.equal(path.dirname(backslashed), dir, 'a Windows path in the name never leaves the folder either');
assert.throws(() => saveChatAttachment(dir, { name: 'big.bin', data: new Uint8Array(MAX_BYTES + 1) }, now), /20MB/u);
assert.throws(() => saveChatAttachment(dir, { name: 'none' }, now), /첨부할 내용/u);
assert.deepEqual(safeName('a.tar.gz'), { stem: 'a.tar', ext: '.gz' });
fs.utimesSync(first.path, new Date(now - KEEP_MS - 60000), new Date(now - KEEP_MS - 60000));
saveChatAttachment(dir, { name: 'later.txt', data: new Uint8Array([1]) }, now);
assert.equal(fs.existsSync(first.path), false, 'a week-old file is cleared on the next save');
fs.rmSync(path.dirname(dir), { recursive: true, force: true });
console.log('PASS chat attachments: readable unique names keep the extension, 0600, 20 MB limit, no path escape, week-old files cleared');
