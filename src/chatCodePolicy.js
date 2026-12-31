'use strict';

// 답 속 정책 링크 in the chat (설정 > 실험실): the code one AI turn changed, with the product rule
// each change makes true, written by a separate short AI request on the chat's
// own account. The conversation and the AI working in it are not touched.
// Only files inside the terminal's folder, or inside the git repository that
// holds a file the AI changed, are read or sent (see placeOf).

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { accountEnv } = require('./claudeAccounts');

const MAX_ROWS = 40;
const MAX_HUNKS = 24;
const MAX_HUNK_CHARS = 6000;
const MAX_BEFORE_CHARS = 1500;
const MAX_PROMPT_CHARS = 80000;
const MAX_REPLY_CHARS = 12000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const CONTEXT_LINES = 3;
const MAX_SHOWN_LINES = 48;
const TIMEOUT_MS = 120000;
const CACHE_SIZE = 200;
const CLAUDE_MODEL = 'haiku';
const LANGUAGES = { ko: 'Korean', en: 'English', 'zh-CN': 'Simplified Chinese' };

// Never read or sent: secrets by name, keys, databases, git's own files. A code
// file that merely has "secret" or "id_" in its name (secret.js, id_map.js) is fine;
// secret data files (secrets.json) and folders (secrets/) are not.
const BLOCKED = new RegExp([
  String.raw`(?:^|[/\\])(?:\.env(?:\.[^/\\]*)?|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|\.pypirc|\.git|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?(?:\.pub)?|secrets?|credentials?)(?:[/\\]|$)`,
  String.raw`(?:^|[/\\])(?:secrets?|credentials?)\.(?:json|ya?ml|toml|ini|txt|xml|conf|cfg|properties)$`,
  String.raw`\.(?:pem|key|p12|pfx|keystore|jks|sqlite3?|db)$`,
].join('|'), 'iu');
// A change that holds a credential value is left out, not rewritten. Only a value
// written into the code counts: `password = req.body.password` or
// `apiKey = process.env.API_KEY` name a secret but hold none, and are sent.
const CREDENTIAL = new RegExp([
  String.raw`-----BEGIN [\w ]*PRIVATE KEY-----`,
  String.raw`\bBearer\s+(?=[\w.-]*\d)[\w.-]{16,}`,
  // name = "literal" (quoted, no spaces, no ${…}), in code, JSON or YAML.
  String.raw`\b\w*(?:password|passwd|pwd|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|secret)\w*["']?[ \t]*[:=][ \t]*["'\x60](?![^"'\x60\n]*\$\{)[^\s"'\x60]{6,}["'\x60]`,
  // NAME=value on a config line: an unquoted token with a digit, alone on the line.
  String.raw`\b\w*(?:password|passwd|api_?key|access_?token|secret|token)\w*[ \t]*[=:][ \t]*(?=[\w+/=.-]*\d)[\w+/=-]{12,}[ \t]*(?:#.*)?$`,
  // Well-known key shapes, anywhere.
  String.raw`\b(?:sk-(?:ant-|live-|proj-|test-)?[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35})`,
].join('|'), 'imu');

const SYSTEM_PROMPT = 'Whitebox internal code-policy explainer. You receive code changes an AI coding assistant made and its reply. For each change, state the product or business rule that the changed code makes true. Never use tools. Output exactly one JSON object and nothing else.';

// The changed fragments of one tool call: [{ file, before, after }].
function hunksOf(name, input) {
  const tool = String(name || '').toLowerCase();
  if (typeof input === 'string' && /^\s*\{/u.test(input)) { try { input = JSON.parse(input); } catch { /* raw text */ } }
  if (input && typeof input === 'object') {
    const file = input.file_path || input.path || input.notebook_path || '';
    if (/^(?:edit|str_replace)/u.test(tool) && typeof input.new_string === 'string') return [{ file, before: String(input.old_string || ''), after: input.new_string }];
    if (tool === 'multiedit' && Array.isArray(input.edits)) {
      return input.edits.filter(edit => typeof edit?.new_string === 'string').map(edit => ({ file, before: String(edit.old_string || ''), after: edit.new_string }));
    }
    if (/^(?:write|create_file)/u.test(tool) && typeof input.content === 'string') return [{ file, before: '', after: input.content }];
    for (const key of ['input', 'patch']) if (typeof input[key] === 'string') return patchHunks(input[key]);
    return [];
  }
  return typeof input === 'string' ? patchHunks(input) : [];
}

// Codex's apply_patch: each @@ part of an updated file, and each added file.
function patchHunks(text) {
  const start = String(text).indexOf('*** Begin Patch');
  if (start < 0) return [];
  const out = [];
  let file = '', mode = '', before = [], after = [];
  const flush = () => {
    if (file && mode !== 'delete' && after.some(line => line.trim())) out.push({ file, before: before.join('\n'), after: after.join('\n') });
    before = []; after = [];
  };
  for (const line of String(text).slice(start).split(/\r?\n/u)) {
    const header = line.match(/^\*\*\* (Update|Add|Delete) File: (.+)$/u);
    if (header) { flush(); file = header[2].trim(); mode = header[1].toLowerCase(); continue; }
    if (line.startsWith('*** Move to: ')) { file = line.slice(13).trim(); continue; }
    if (line.startsWith('*** End Patch')) break;
    if (line.startsWith('*** ')) continue;
    if (line.startsWith('@@')) { flush(); continue; }
    if (!file || mode === 'delete') continue;
    if (line.startsWith('+')) after.push(line.slice(1));
    else if (line.startsWith('-')) before.push(line.slice(1));
    else { before.push(line.slice(1)); after.push(line.slice(1)); }
  }
  flush();
  return out;
}

const posix = rel => rel.split(path.sep).join('/');
const within = (base, real) => { const rel = path.relative(base, real); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : ''; };
const realOr = file => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
// The real path (links followed, so a link cannot lead anywhere else); a file
// not there (any more) by its real folder; null when neither is.
function realFile(wanted) {
  try { return fs.realpathSync(wanted); } catch {
    try { return path.join(fs.realpathSync(path.dirname(wanted)), path.basename(wanted)); } catch { return null; }
  }
}
// The folder holding .git (a folder, or a worktree's .git file) above `dir`.
function gitRootOf(dir) {
  for (let at = dir, n = 0; n < 64; n++) {
    if (fs.existsSync(path.join(at, '.git'))) return at;
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
  return null;
}
// A repository a changed file may be read from: not the home folder or the disk
// root themselves, not a temp folder (an AI's scratch files), and not a
// dot-folder, Library or AppData in the home folder (settings, other apps).
function repoAllowed(repo, { home, temps }) {
  if (repo === path.parse(repo).root || repo === home) return false;
  if (temps.some(temp => repo === temp || within(temp, repo))) return false;
  const inHome = within(home, repo);
  if (inHome) { const first = inHome.split(path.sep)[0]; if (first.startsWith('.') || first === 'Library' || first === 'AppData') return false; }
  return true;
}

// Where a changed file may be read from and sent, or why not:
//   { file, rel }                     inside the terminal's folder (rel to it)
//   { file, rel, outside: true }      inside the git repository that holds it
//                                     (an AI often works in a worktree or a
//                                     sibling project); rel is "<repo>/<path>"
//   { skip: 'outside' | 'name' }      neither, or a secret by its name
function placeOf(root, file, { repos = true, home = realOr(os.homedir()), temps = [realOr(os.tmpdir()), realOr('/tmp'), '/private/tmp'] } = {}) {
  if (typeof root !== 'string' || !root || typeof file !== 'string' || !file || file.length > 1000 || file.includes('\0')) return { skip: 'outside' };
  let base;
  try { base = fs.realpathSync(root); } catch { return { skip: 'outside' }; }
  const real = realFile(path.resolve(base, file));
  if (!real) return { skip: 'outside' };
  const rel = within(base, real);
  if (rel) return BLOCKED.test(rel) ? { skip: 'name' } : { file: real, rel: posix(rel) };
  const repo = repos ? gitRootOf(path.dirname(real)) : null;
  if (!repo || !repoAllowed(repo, { home: realOr(home), temps: temps.map(realOr) })) return { skip: 'outside' };
  const inRepo = within(repo, real);
  if (!inRepo) return { skip: 'outside' };
  if (BLOCKED.test(inRepo)) return { skip: 'name' };
  return { file: real, rel: `${path.basename(repo)}/${posix(inRepo)}`, outside: true };
}
// Inside the terminal's folder only: { file, rel } or null.
function inside(root, file) {
  const place = placeOf(root, file, { repos: false });
  return place.skip ? null : place;
}
// How a left-out file is named to the person: home as ~.
const shown = file => {
  const text = String(file || '').slice(0, 300);
  const home = os.homedir();
  return home && text.startsWith(home + path.sep) ? `~${text.slice(home.length)}` : text;
};

const trimEdges = lines => {
  let first = 0, last = lines.length;
  while (first < last && !lines[first].trim()) first++;
  while (last > first && !lines[last - 1].trim()) last--;
  return lines.slice(first, last);
};
// Where the fragment's lines are in the text now (1-based), or null.
function locate(text, fragment) {
  const want = trimEdges(String(fragment).split(/\r?\n/u)).map(line => line.trim());
  if (!want.length) return null;
  const lines = String(text).split(/\r?\n/u);
  for (let i = 0; i + want.length <= lines.length; i++) {
    let k = 0;
    while (k < want.length && lines[i + k].trim() === want[k]) k++;
    if (k === want.length) return { first: i + 1, last: i + want.length };
  }
  return null;
}

// The lines of the change a rule names, as the change has them; the whole
// change when the answer named none or lines the change does not have.
function linesOf(after, code) {
  if (typeof code !== 'string' || !code.trim()) return after;
  const found = locate(after, code);
  return found ? after.split(/\r?\n/u).slice(found.first - 1, found.last).join('\n') : after;
}

const clip = (text, max) => text.length > max ? `${text.slice(0, max)}\n…` : text;

function promptFor({ hunks, reply, locale }) {
  const language = LANGUAGES[locale] || LANGUAGES.ko;
  const parts = [
    `Write "rule" and "explain" in ${language}.`,
    '',
    'The assistant\'s reply to the person:',
    '<reply>', clip(String(reply || ''), MAX_REPLY_CHARS), '</reply>',
    '',
    'Code changes:',
  ];
  for (const [index, hunk] of hunks.entries()) {
    parts.push(`[${index + 1}] ${hunk.rel}`);
    if (hunk.before.trim()) parts.push('<before>', clip(hunk.before, MAX_BEFORE_CHARS), '</before>');
    parts.push('<after>', hunk.after, '</after>', '');
  }
  parts.push(
    'Return {"items":[{"n":1,"rule":"…","code":"…","explain":"…","quote":"…"}]}.',
    '- One item per rule. A change that carries several rules gets several items with the same n; every change number gets at least one item.',
    '- rule: a product or business rule the change makes true, as one plain sentence a non-developer understands: what the app, the user or the data does and when. Not how the code is written. "" when the change carries no such rule (tests, renames, formatting, logging, comments).',
    '- code: the whole lines of that change, copied exactly, that make this rule true. "" for the whole change.',
    '- explain: one or two short sentences on what those lines do.',
    '- quote: 5 to 80 characters copied exactly from the reply where it talks about this change, or "".',
  );
  return parts.join('\n');
}

// The JSON object in an answer, or null.
function parseAnswer(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}
// The final text of `claude -p --output-format json` or `codex exec --json`.
function answerOf(provider, stdout) {
  if (provider === 'claude') {
    const result = parseAnswer(stdout);
    return result && !result.is_error && typeof result.result === 'string' ? result.result : null;
  }
  let last = null;
  for (const line of String(stdout).split('\n')) {
    if (!line.includes('agent_message')) continue;
    try { const event = JSON.parse(line); if (event.item?.type === 'agent_message' && typeof event.item.text === 'string') last = event.item.text; } catch { /* not an event */ }
  }
  return last;
}

function commandFor(provider, { file, account, env, cwd, platform }) {
  if (provider === 'claude') {
    const args = ['-p', '--output-format', 'json', '--no-session-persistence', '--safe-mode', '--tools', '',
      '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--settings', JSON.stringify({ disableAllHooks: true }),
      '--system-prompt', SYSTEM_PROMPT, '--model', CLAUDE_MODEL];
    const runFile = account?.wrapper && platform !== 'win32' ? account.wrapper.file : file;
    return { file: runFile, args, env: account ? accountEnv(account, env, platform) : env, cwd, group: Boolean(account?.wrapper) && platform !== 'win32' };
  }
  const args = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
    '--sandbox', 'read-only', '-C', cwd, '-c', 'features.shell_tool=false', '-c', 'features.hooks=false',
    '-c', 'agents.enabled=false', '-c', 'apps._default.enabled=false', '-c', 'web_search="disabled"',
    '-c', 'project_doc_max_bytes=0', '-c', 'model_reasoning_effort="low"',
    '-c', `developer_instructions=${JSON.stringify(SYSTEM_PROMPT)}`, '-'];
  return { file, args, env, cwd, group: false };
}

// Runs one request: resolves with the answer text, or rejects with a code.
function runOnce({ file, args, env, cwd, group }, prompt, { run = spawn, timeoutMs = TIMEOUT_MS, provider } = {}) {
  return new Promise((resolve, reject) => {
    let child, stdout = '', size = 0, settled = false;
    const finish = (error, value) => {
      if (settled) return; settled = true; clearTimeout(timer);
      try { if (group) process.kill(-child.pid, 'SIGKILL'); else if (child && child.exitCode === null) child.kill('SIGKILL'); } catch { /* Already gone. */ }
      if (error) reject(error); else resolve(value);
    };
    const fail = code => Object.assign(new Error(code), { code });
    const timer = setTimeout(() => finish(fail('TIMEOUT')), timeoutMs);
    try {
      child = run(file, args, { cwd, env: { ...env, NO_COLOR: '1', FORCE_COLOR: '0' }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: false, ...(group ? { detached: true } : {}) });
    } catch { finish(fail('START')); return; }
    child.once('error', () => finish(fail('START')));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_OUTPUT_BYTES) { finish(fail('OUTPUT')); return; }
      stdout += chunk;
    });
    child.once('close', () => {
      const text = answerOf(provider, stdout);
      if (text == null) finish(fail('ANSWER')); else finish(null, text);
    });
    child.stdin.end(prompt, 'utf8');
  });
}

class ChatCodePolicy {
  // manager(): the terminal manager; conversation(): TerminalConversation;
  // providers: ChatProviders (where claude and codex are); accounts: ClaudeAccounts.
  // cacheFile: where finished explanations are kept, so links made once come
  // back after a restart without asking the AI again.
  constructor({ manager, conversation, providers, accounts, platform = process.platform, env = process.env, run = spawn, timeoutMs = TIMEOUT_MS, tmp = os.tmpdir(), places = {}, cacheFile = '' }) {
    Object.assign(this, { manager, conversation, providers, accounts, platform, env, run, timeoutMs, tmp, places, cacheFile });
    this.cache = new Map();
    this.pending = new Map();
    if (cacheFile) {
      try {
        const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        for (const [key, value] of Array.isArray(saved?.entries) ? saved.entries.slice(-CACHE_SIZE) : []) {
          if (typeof key === 'string' && value?.ok === true && Array.isArray(value.items)) this.cache.set(key, value);
        }
      } catch { /* none yet, or unreadable: start empty */ }
    }
  }

  saveCache() {
    if (!this.cacheFile) return;
    try {
      const temporary = `${this.cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify({ version: 1, entries: [...this.cache.entries()] }), { mode: 0o600 });
      fs.renameSync(temporary, this.cacheFile);
    } catch { /* kept in memory only */ }
  }

  async folder(id, creationId) {
    const live = await this.manager().get(id, false);
    return live && live.creationId === creationId && typeof live.cwd === 'string' && live.cwd ? live.cwd : null;
  }

  // { ok: true, items: [{ n, file, label, after, rule, explain, quote }], left, skipped }
  // or { ok: false, reason, skipped }. skipped: [{ file, why }] the changes not
  // sent, why 'outside' | 'name' | 'secret' | 'size' | 'limit'.
  async explain({ id, creationId, rowIds, reply = '', account = '', locale = 'ko' } = {}) {
    if (typeof id !== 'string' || typeof creationId !== 'string' || !Array.isArray(rowIds)) return { ok: false, reason: 'request' };
    const cwd = await this.folder(id, creationId);
    if (!cwd) return { ok: false, reason: 'session' };
    const hunks = [], skipped = [];
    const skip = (file, why) => { if (skipped.length < 40) skipped.push({ file: shown(file), why }); };
    let provider = '';
    for (const rowId of rowIds.slice(0, MAX_ROWS)) {
      if (typeof rowId !== 'string') continue;
      const call = await this.conversation().toolInput({ id, creationId, rowId });
      if (!call) continue;
      provider = provider || call.provider;
      for (const hunk of hunksOf(call.name, call.input)) {
        const place = placeOf(cwd, hunk.file, this.places);
        if (place.skip) { skip(hunk.file, place.skip); continue; }
        if (CREDENTIAL.test(`${hunk.before}\n${hunk.after}`)) { skip(place.rel, 'secret'); continue; }
        if (hunk.after.length > MAX_HUNK_CHARS * 4) { skip(place.rel, 'size'); continue; }
        if (hunks.length >= MAX_HUNKS) { skip(place.rel, 'limit'); continue; }
        // file: what lines() is given back (a path outside the folder is absolute).
        hunks.push({ row: rowId, rel: place.rel, file: place.outside ? place.file : place.rel, before: hunk.before, after: clip(hunk.after, MAX_HUNK_CHARS) });
      }
    }
    if (!hunks.length) return { ok: false, reason: skipped.length ? 'hidden' : 'nothing', skipped };
    let prompt = promptFor({ hunks, reply, locale });
    while (prompt.length > MAX_PROMPT_CHARS && hunks.length > 1) { skip(hunks.pop().rel, 'limit'); prompt = promptFor({ hunks, reply, locale }); }
    const key = crypto.createHash('sha256').update(`${provider}\n${account}\n${prompt}`).digest('hex');
    if (this.cache.has(key)) return { ...this.cache.get(key), cached: true };
    if (!this.pending.has(key)) {
      this.pending.set(key, this.ask(provider, account, prompt).finally(() => this.pending.delete(key)));
    }
    let answer;
    try { answer = await this.pending.get(key); } catch (error) { return { ok: false, reason: String(error.code || 'ANSWER').toLowerCase() }; }
    const said = Array.isArray(answer?.items) ? answer.items.filter(item => item && typeof item === 'object') : [];
    const text = value => typeof value === 'string' ? value.trim().slice(0, 600) : '';
    const items = [];
    for (const [index, hunk] of hunks.entries()) {
      const mine = said.filter(item => Number(item.n) === index + 1);
      for (const one of (mine.length ? mine : [{}]).slice(0, 8)) {
        const quote = text(one.quote);
        items.push({ n: items.length + 1, change: index + 1, row: hunk.row, file: hunk.file, label: hunk.rel, after: linesOf(hunk.after, one.code), rule: text(one.rule), explain: text(one.explain),
          // Only words that are really in the reply are marked there.
          quote: quote.length >= 5 && String(reply).includes(quote) ? quote : '' });
      }
    }
    const result = { ok: true, provider, items, left: skipped.length, skipped };
    this.cache.set(key, result);
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
    this.saveCache();
    return result;
  }

  async ask(provider, accountId, prompt) {
    if (!this.providers.claude && !this.providers.codex) await this.providers.check();
    let command;
    if (provider === 'codex') {
      const codex = this.providers.codex;
      if (!codex?.file) throw Object.assign(new Error('NOT_INSTALLED'), { code: 'NOT_INSTALLED' });
      command = commandFor('codex', { file: codex.file, env: codex.PATH ? { ...this.env, PATH: codex.PATH } : this.env, cwd: this.tmp, platform: this.platform });
    } else {
      const account = accountId ? await this.accounts?.get(accountId) : null;
      if (accountId && !account) throw Object.assign(new Error('ACCOUNT'), { code: 'ACCOUNT' });
      const usable = this.providers.askable(account);
      if (!usable) throw Object.assign(new Error('NOT_INSTALLED'), { code: 'NOT_INSTALLED' });
      command = commandFor('claude', { file: usable.claude.file, account, env: usable.env, cwd: this.tmp, platform: this.platform });
    }
    const text = await runOnce(command, prompt, { run: this.run, timeoutMs: this.timeoutMs, provider: provider === 'codex' ? 'codex' : 'claude' });
    const parsed = parseAnswer(text);
    if (!parsed) throw Object.assign(new Error('ANSWER'), { code: 'ANSWER' });
    return parsed;
  }

  // The fragment's lines as the file has them now, with a few around them.
  // status: 'same' (found), 'changed' (the file no longer has these lines),
  // 'missing' (no file), 'hidden' (not a place placeOf allows, or too big).
  async lines({ id, creationId, file, after } = {}) {
    if (typeof id !== 'string' || typeof creationId !== 'string' || typeof after !== 'string') return { status: 'hidden' };
    const cwd = await this.folder(id, creationId);
    const place = cwd ? placeOf(cwd, file, this.places) : { skip: 'outside' };
    if (place.skip) return { status: 'hidden' };
    let stat;
    try { stat = await fs.promises.stat(place.file); } catch { return { status: 'missing', file: place.rel }; }
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return { status: 'hidden', file: place.rel };
    const text = await fs.promises.readFile(place.file, 'utf8');
    const found = locate(text, after);
    if (!found) return { status: 'changed', file: place.rel };
    const all = text.split(/\r?\n/u);
    const from = Math.max(1, found.first - CONTEXT_LINES);
    const to = Math.min(all.length, found.last + CONTEXT_LINES, from + MAX_SHOWN_LINES - 1);
    const lines = [];
    for (let n = from; n <= to; n++) lines.push({ n, text: all[n - 1], hit: n >= found.first && n <= found.last });
    return { status: 'same', file: place.rel, first: found.first, last: found.last, lines };
  }
}

module.exports = { ChatCodePolicy, linesOf, hunksOf, patchHunks, inside, placeOf, locate, promptFor, parseAnswer, answerOf, commandFor, runOnce, BLOCKED, CREDENTIAL };
