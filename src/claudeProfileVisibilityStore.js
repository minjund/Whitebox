'use strict';

const fs = require('fs');
const path = require('path');

// The Claude profiles the user chose not to see, by claudeProfileId. It is a
// display choice only: nothing is signed out, changed or refused because of it.
// A missing or damaged file hides nothing. An id whose folder is not there now is
// kept, so a folder that comes back is still hidden.
const ID = /^[0-9a-f]{12}$/u;
const MAX_HIDDEN = 256;

class ClaudeProfileVisibilityStore {
  constructor(file, onError = () => {}) {
    this.file = file;
    this.onError = onError;
    this.hidden = null;
  }

  read() {
    if (this.hidden) return this.hidden;
    this.hidden = new Set();
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!Array.isArray(saved?.hidden)) throw new Error('The hidden profile list is damaged.');
      this.hidden = new Set(saved.hidden.filter(id => typeof id === 'string' && ID.test(id)).slice(0, MAX_HIDDEN));
    } catch (error) {
      if (error?.code !== 'ENOENT') this.onError(error);
    }
    return this.hidden;
  }

  snapshot() {
    return { hidden: [...this.read()] };
  }

  // The choice changes only once it is on disk: a failed save throws and leaves
  // both the file and what is shown as they were.
  setHidden(id, hidden) {
    if (typeof id !== 'string' || !ID.test(id) || typeof hidden !== 'boolean') throw new Error('Unknown Claude profile.');
    const next = new Set(this.read());
    if (hidden) next.add(id); else next.delete(id);
    if (next.size > MAX_HIDDEN) throw new Error('Too many hidden Claude profiles.');
    const temporary = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify({ hidden: [...next] }, null, 2), 'utf8');
    fs.renameSync(temporary, this.file);
    this.hidden = next;
    return this.snapshot();
  }

  // The usage answer with `hidden` on each Claude profile.
  decorate(usage) {
    const claude = usage?.providers?.claude;
    if (!Array.isArray(claude?.profiles)) return usage;
    const hidden = this.read();
    const profiles = claude.profiles.map(profile => ({ ...profile, hidden: hidden.has(profile.id) }));
    return { ...usage, providers: { ...usage.providers, claude: { ...claude, profiles } } };
  }
}

module.exports = { ClaudeProfileVisibilityStore };
