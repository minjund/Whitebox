'use strict';
// Files attached in a chat pane. The AI gets a path, so each file is written to
// the app's own folder under a fresh name that keeps a readable stem and the
// extension (Claude and Codex decide by the extension that a path is an image).
// Files older than a week are removed when a new one is saved.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 20 * 1024 * 1024;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

function safeName(name) {
  const base = path.basename(String(name || 'file')).normalize('NFC');
  const ext = (path.extname(base).match(/^\.[A-Za-z0-9]{1,8}$/u) || [''])[0].toLowerCase();
  const stem = base.slice(0, base.length - path.extname(base).length).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/gu, '').slice(0, 60) || 'file';
  return { stem, ext };
}

function prune(directory, now) {
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    try { if (now - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true }); } catch { /* a file in use stays */ }
  }
}

function saveChatAttachment(directory, payload = {}, now = Date.now()) {
  const data = payload.data;
  const bytes = data instanceof Uint8Array ? data : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
  if (!bytes) throw new Error('첨부할 내용이 없어요.');
  if (bytes.length > MAX_BYTES) throw new Error('20MB보다 큰 파일은 첨부할 수 없어요.');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { prune(directory, now); } catch { /* pruning never blocks a send */ }
  let { stem, ext } = safeName(payload.name);
  if (!ext && /^image\/(png|jpeg|gif|webp)$/u.test(String(payload.type || ''))) ext = `.${payload.type.split('/')[1].replace('jpeg', 'jpg')}`;
  const file = path.join(directory, `${stem}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  fs.writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' });
  return { path: file };
}

module.exports = { saveChatAttachment, safeName, MAX_BYTES, KEEP_MS };
