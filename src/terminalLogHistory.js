'use strict';

// Which Claude or Codex transcript files each terminal has used, oldest first.
// A terminal keeps its id and creation id while its AI is cleared (/clear),
// resumed or started again, and each of those writes a new transcript file; the
// chat shows them one after another, from the first conversation in the
// terminal. Paths come only from the process observation (the exact AI process
// in that terminal), never from a page or a renderer.
const fs = require('fs');
const path = require('path');

const MAX_TERMINALS = 300;
const MAX_FILES = 40;
const SAVE_DELAY_MS = 2000;
const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9:._-]{1,200}$/u.test(value);

class TerminalLogHistory {
  constructor({ file, fileSystem = fs, now = Date.now, saveDelayMs = SAVE_DELAY_MS, maxTerminals = MAX_TERMINALS, maxFiles = MAX_FILES } = {}) {
    Object.assign(this, { file, fileSystem, now, saveDelayMs, maxTerminals, maxFiles });
    this.terminals = null;
    this.timer = null;
  }

  load() {
    if (this.terminals) return this.terminals;
    this.terminals = new Map();
    try {
      const data = JSON.parse(this.fileSystem.readFileSync(this.file, 'utf8'));
      for (const [key, value] of Object.entries(data?.terminals || {})) {
        const files = (value?.files || []).filter(entry => typeof entry?.file === 'string' && path.isAbsolute(entry.file) && ['claude', 'codex'].includes(entry.provider));
        if (files.length) this.terminals.set(key, { at: Number(value.at) || 0, files: files.slice(-this.maxFiles) });
      }
    } catch { /* a missing or damaged list starts empty */ }
    return this.terminals;
  }

  // Records the transcript a terminal's AI writes now. A file seen again (a
  // resumed conversation) moves to the end: it is the newest one again.
  remember({ id, creationId, provider, file } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId || !['claude', 'codex'].includes(provider) || typeof file !== 'string' || !path.isAbsolute(file)) return false;
    const terminals = this.load(), key = `${id}|${creationId}`;
    const entry = terminals.get(key) || { at: 0, files: [] };
    const last = entry.files.at(-1);
    if (last?.file === file) { entry.at = this.now(); terminals.set(key, entry); return false; }
    entry.files = [...entry.files.filter(item => item.file !== file), { file, provider, at: this.now() }].slice(-this.maxFiles);
    entry.at = this.now();
    terminals.delete(key); terminals.set(key, entry);
    while (terminals.size > this.maxTerminals) {
      const oldest = [...terminals.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      terminals.delete(oldest[0]);
    }
    this.schedule();
    return true;
  }

  // Oldest first.
  files(id, creationId) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId) return [];
    return (this.load().get(`${id}|${creationId}`)?.files || []).map(item => ({ ...item }));
  }

  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.saveDelayMs);
    this.timer.unref?.();
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.terminals || !this.file) return;
    const temporary = `${this.file}.${process.pid}.tmp`;
    try {
      this.fileSystem.mkdirSync(path.dirname(this.file), { recursive: true });
      this.fileSystem.writeFileSync(temporary, JSON.stringify({ version: 1, terminals: Object.fromEntries(this.terminals) }), { encoding: 'utf8', mode: 0o600 });
      this.fileSystem.renameSync(temporary, this.file);
    } catch { /* the list is a convenience; the next change writes it again */ }
  }
}

module.exports = { TerminalLogHistory };
