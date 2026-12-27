'use strict';
// The account changes made in running chats (src/claudeAccountSwitch.js), kept
// with the app's own data. The conversation's two transcripts say nothing of
// each other, so this is what tells the chat where to show the change, the
// lists which transcript goes on in another one, and a restarted app what was
// under way. Nothing here is ever sent to an AI.
const fs = require('fs');
const path = require('path');

const MAX_RECORDS = 500;
// 'undone': changed again before a first message, so the conversation never went on there.
const ENDED = ['done', 'undone', 'returned', 'failed'];
const SESSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const valid = item => item && typeof item === 'object' && typeof item.id === 'string' && typeof item.state === 'string' && typeof item.terminalId === 'string'
  && [item.from, item.to].every(side => side && typeof side.account === 'string' && typeof side.name === 'string' && (!side.sessionId || SESSION.test(side.sessionId)));

class AccountSwitchStore {
  constructor({ file, onChange = () => {} }) {
    Object.assign(this, { file, onChange, records: new Map() });
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const item of Array.isArray(saved?.switches) ? saved.switches : []) if (valid(item)) this.records.set(item.id, item);
    } catch { /* None yet, or unreadable: chats go on without the notices. */ }
  }
  all() { return [...this.records.values()]; }
  get(id) { return this.records.get(id) || null; }
  save(record) {
    this.records.set(record.id, record);
    // The oldest finished ones go first; one under way is never forgotten.
    const over = this.records.size - MAX_RECORDS;
    if (over > 0) for (const item of this.all().filter(value => ENDED.includes(value.state)).sort((a, b) => a.at - b.at).slice(0, over)) this.records.delete(item.id);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const next = `${this.file}.tmp`;
    fs.writeFileSync(next, JSON.stringify({ version: 1, switches: this.all() }), { mode: 0o600 });
    fs.renameSync(next, this.file);
    this.onChange(this.finished());
  }
  // The changes that took place: `from` goes on in `to`.
  finished() {
    return this.all().filter(item => item.state === 'done' && item.to.sessionId).sort((a, b) => a.at - b.at)
      .map(({ id, terminalId, at, after = '', fresh = false, from, to }) => ({ id, terminalId, at, after, fresh, from, to }));
  }
}

module.exports = { AccountSwitchStore, ENDED };
