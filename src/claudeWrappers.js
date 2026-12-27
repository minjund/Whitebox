'use strict';
// A command of the person's own that runs Claude on one config folder:
// `claude-<name>` for ~/.claude-<name>, such as a company's claude-work. It may
// bring a gateway and a login of its own, which the folder does not hold, so
// `claude` with CLAUDE_CONFIG_DIR alone would come up signed out there.
//
// This is the only place that says which command belongs to a folder.
// ClaudeProfileUsage asks it for a folder without a Claude login of its own, and
// everything else (lists, new chats, account changes) takes the answer from
// ClaudeProfileUsage.account(). No wrapper is read or run here.
const fs = require('fs');
const path = require('path');

// One plain word in every shell.
const NAME = /^\.(claude-[A-Za-z0-9][A-Za-z0-9._-]{0,62})$/u;
const SHELL_MS = 30 * 60_000, RETRY_MS = 60_000;
const WINDOWS_ENDS = ['.exe', '.cmd', '.bat'];

class ClaudeWrappers {
  // `shellPath`: the PATH of the person's login shell, for an app that was not
  // given it; '' when the shell did not answer.
  constructor({ home, env = process.env, platform = process.platform, shellPath = async () => '', now = Date.now }) {
    Object.assign(this, { home: path.resolve(home), env, platform, shellPath, now, asked: null });
  }
  // The command a folder would have, or ''. Only a folder that Claude has kept a
  // conversation in counts: other tools name their folders this way too.
  nameFor(dir) {
    if (path.dirname(dir) !== this.home) return '';
    const name = NAME.exec(path.basename(dir))?.[1] || '';
    return name && ['projects', 'sessions'].some(item => fs.existsSync(path.join(dir, item))) ? name : '';
  }
  on(name, PATH) {
    const windows = this.platform === 'win32';
    for (const dir of String(PATH || '').split(path.delimiter)) {
      if (!path.isAbsolute(dir)) continue;
      for (const end of windows ? WINDOWS_ENDS : ['']) {
        const file = path.join(dir, name + end);
        try {
          if (!fs.statSync(file).isFile()) continue;
          if (!windows) fs.accessSync(file, fs.constants.X_OK);
          return file;
        } catch { /* Not in this folder. */ }
      }
    }
    return '';
  }
  own() { return this.env[Object.keys(this.env).find(key => key.toUpperCase() === 'PATH')] || ''; }
  // What the app's own PATH says, at once: { name, file } or null.
  near(dir) {
    const name = this.nameFor(dir), file = name && this.on(name, this.own());
    return file ? { name, file } : null;
  }
  // The same, and `PATH` for one that only the person's shell knows.
  async find(dir) {
    const near = this.near(dir), name = near ? '' : this.nameFor(dir);
    if (near || !name || this.platform === 'win32') return near;
    if (!this.asked || this.now() >= this.asked.until) {
      const asked = { until: this.now() + SHELL_MS };
      asked.PATH = Promise.resolve().then(() => this.shellPath()).catch(() => '').then(PATH => { if (!PATH) asked.until = this.now() + RETRY_MS; return PATH || ''; });
      this.asked = asked;
    }
    const PATH = await this.asked.PATH, file = this.on(name, PATH);
    return file ? { name, file, PATH } : null;
  }
}

module.exports = { ClaudeWrappers };
