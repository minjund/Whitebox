'use strict';

// The conversation behind one terminal, for its chat pane and the phone: the
// exact Claude or Codex process running in the terminal, its own transcript
// file, and the user, assistant and tool rows parsed from it. The latest part
// is read on every change; earlier parts are read on request, a few megabytes
// at a time going back to the start of the file and then on through the
// transcripts the same terminal used before (/clear, a restarted AI), so the
// chat can be scrolled back to the first conversation in the terminal.
// Tool rows and thinking carry a short preview; their whole text (a tool's full
// input and its output) is read on request, when the row is opened (detail()).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exactProcess } = require('./terminalReview');
const { scanProcesses } = require('./processMonitor');
const { SwitchCopies, changesBefore } = require('./accountSwitchCopies');
const { locateTranscript } = require('./claudeTranscripts');
const { clipToolText, codeModeCalls } = require('./agentMonitor/codexCodeMode');

const CHAT_PROVIDERS = new Set(['claude', 'codex']);
// The latest part, read again whenever the log grows. 8 MB parses in well under
// 0.1 s; the part keeps its start while it grows to LIVE_MAX_BYTES, so the rows a
// reader scrolled back to keep their place, then starts again 8 MB from the end.
const TAIL_BYTES = 8 * 1024 * 1024;
const LIVE_MAX_BYTES = 16 * 1024 * 1024;
// Earlier parts are read this much at a time; they never change, so they are cached.
const PAGE_BYTES = 4 * 1024 * 1024;
const MAX_PAGES_PER_READ = 40;
// Reading a transcript for the sessions it copies: chunk size, overlap with the last read, files remembered.
const LINEAGE_CHUNK = 1024 * 1024;
const DERIVED_TAIL = 64 * 1024;
const MAX_LINEAGE_FILES = 400;
// Rows the chat pane gets by default; the phone asks for fewer.
const LIVE_MESSAGES = 300;
const MAX_FROM_MESSAGES = 3000;
const MAX_CACHE = 16;
const MAX_PAGE_CACHE = 24;
// The most of one detail field (a tool's input or output) sent to a chat.
const DETAIL_MAX_CHARS = 1_000_000;
// What a tool row and a thinking row carry before they are opened.
const PREVIEW_CHARS = 600;
const safeId = value => /^[a-zA-Z0-9:._-]{1,200}$/u.test(value || '');
const fileKey = file => crypto.createHash('sha256').update(String(file)).digest('base64url').slice(0, 16);

// Text the provider injects into the user's turn is not what the person typed.
function cleanUserText(text) {
  return String(text || '')
    .replace(/<system-reminder(?:\s[^>]*)?>[\s\S]*?<\/system-reminder>/gu, '')
    .replace(/<local-command-(?:caveat|stdout|stderr)>[\s\S]*?<\/local-command-(?:caveat|stdout|stderr)>/gu, '')
    .replace(/<command-message>[\s\S]*?<\/command-message>/gu, '')
    .replace(/<command-name>([\s\S]*?)<\/command-name>/gu, '$1')
    .replace(/<command-args>([\s\S]*?)<\/command-args>/gu, ' $1')
    .replace(/<\/?pasted_content(?:\s+id="[^"]*")?\s*>/gu, '')
    // A "! command" the person ran in Claude's input box.
    .replace(/^\s*<bash-input>([\s\S]*?)<\/bash-input>\s*$/u, '! $1')
    // Claude's wrapper around a message typed while it worked: keep the message.
    .replace(/^\s*The user sent a new message while you were working:\n([\s\S]*?)(?:\n\nThis is how Claude Code surfaces messages[\s\S]*)?$/u, '$1')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

// What Claude records as a user row but the person did not write: the mark of
// a stopped turn, and the output of a "! command" (its input is the person's).
const STOPPED = /^\s*\[Request interrupted by user(?: for tool use)?\]\s*$/u;
const tagged = (text, tag) => [...String(text).matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'gu'))].map(match => match[1]).join('\n');
// Claude refused to send because the session was signed in with another
// account; its next message only picks the account (it reaches no AI).
const OTHER_ACCOUNT = /^\s*This session belongs to another account, so nothing was sent\./u;
function eventOf(message) {
  if (message.role === 'assistant' && OTHER_ACCOUNT.test(String(message.text || ''))) return { kind: 'account', text: '' };
  if (message.role !== 'user') return null;
  const text = String(message.text || '');
  if (STOPPED.test(text)) return { kind: 'stopped', text: '' };
  if (/^\s*<bash-(?:stdout|stderr)>/u.test(text)) return { kind: 'output', text: [tagged(text, 'bash-stdout'), tagged(text, 'bash-stderr')].filter(part => part.trim()).join('\n').trim() };
  return null;
}
function chatRows(messages) {
  const rows = [];
  for (const message of messages || []) {
    if (!['user', 'assistant', 'tool', 'thinking'].includes(message.role)) continue;
    const event = eventOf(message);
    if (event) { rows.push({ id: String(message.id || rows.length), role: 'event', kind: event.kind, text: event.text, title: '', timestamp: message.timestamp || '' }); continue; }
    const text = message.role === 'user' ? cleanUserText(message.text) : String(message.text || '').trim();
    if (!text && message.role !== 'tool') continue;
    if (message.role === 'thinking') {
      rows.push({ id: String(message.id || rows.length), role: 'thinking', text: text.slice(0, PREVIEW_CHARS), more: text.length > PREVIEW_CHARS, title: '', timestamp: message.timestamp || '' });
      continue;
    }
    // The parser also turns Claude's "last-prompt" record into a user row; the
    // same words right after the real request are that record, not a new turn.
    const previous = rows.at(-1);
    if (message.role === 'user' && previous?.role === 'user' && previous.text === text) continue;
    rows.push({
      id: String(message.id || rows.length),
      role: message.role,
      // A long patch keeps its file lines so the chat can count every file.
      // The whole input and the output come with detail(), when the row is opened.
      text: message.role === 'tool' ? clipToolText(text, PREVIEW_CHARS) : text,
      ...(message.role === 'tool' ? { more: true } : {}),
      title: message.role === 'tool' ? String(message.title || '').slice(0, 80) : '',
      timestamp: message.timestamp || '',
    });
  }
  return rows;
}

// A message typed while Claude works is logged as a queued_command attachment
// where Claude took it in. Newer Claude also writes it into the next user row
// (wrapped, see cleanUserText); older Claude does not, so the chat adds it.
// The attachment keeps the time it was typed, so it is placed by file order:
// at the latest time seen before it.
function claudeQueued(file, start, end) {
  return claudeQueuedFrom(file, start, end).rows;
}

// The same scan, carried on from where an earlier scan of the same range
// start stopped. `carry` holds the rows and latest time of the whole lines
// before `carry.scanned`; only the lines after it are read. A line still being
// written (no newline yet) is scanned but not carried, so it is read again
// once whole. Returns the rows and the carry for the next call.
function claudeQueuedFrom(file, start, end, carry = null) {
  const from = carry && carry.start === start && carry.scanned >= start && carry.scanned <= end ? carry.scanned : start;
  const kept = from === start ? { rows: [], latest: 0 } : carry;
  const { bytes, textStart } = rangeSlice(file, from, end);
  // Split on the byte, so the carried position never depends on decoding.
  const wholeBytes = bytes.lastIndexOf(10) + 1;
  const head = bytes.subarray(0, wholeBytes).toString('utf8'), tail = bytes.subarray(wholeBytes).toString('utf8');
  const scan = (lines, state) => {
    const rows = [...state.rows];
    let latest = state.latest;
    for (const line of lines) {
      const stamp = Date.parse(line.match(/"timestamp":"([^"]+)"/u)?.[1] || '');
      if (Number.isFinite(stamp) && !line.includes('"queued_command"')) latest = Math.max(latest, stamp);
      if (!line.includes('"queued_command"')) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      const item = row?.attachment;
      // With an attached image the prompt is a list of parts ("[Image #9]…" and
      // the image): its words are the message. Skipped, a message sent with an
      // image while Claude worked never showed, and the chat said it still waited.
      const prompt = typeof item?.prompt === 'string' ? item.prompt
        : Array.isArray(item?.prompt) ? item.prompt.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n') : '';
      if (item?.type !== 'queued_command' || !prompt || row.isSidechain) continue;
      if (item.origin?.kind && item.origin.kind !== 'human' || item.commandMode && item.commandMode !== 'prompt') continue;
      const typed = Date.parse(row.timestamp);
      const at = Math.max(Number.isFinite(typed) ? typed : 0, latest);
      rows.push({ id: `queued:${row.uuid || rows.length}`, role: 'user', text: prompt, timestamp: at ? new Date(at).toISOString() : '' });
    }
    return { rows, latest };
  };
  // Whole lines (each ends in a newline) are carried; the rest is this read's only.
  const done = wholeBytes ? scan(head.slice(0, -1).split('\n'), kept) : kept;
  const next = { start, scanned: wholeBytes ? textStart + wholeBytes : from, rows: done.rows, latest: done.latest };
  return { rows: scan(tail.split('\n'), done).rows, carry: next };
}

// Messages typed while Claude works that it has not taken in yet. Claude logs
// each at once ("enqueue"), then "dequeue" (the oldest), "remove" or "popAll"
// (taken back to its input box). `carry` goes on from an earlier scan, as above.
function claudeWaitingFrom(file, start, end, carry = null) {
  const on = carry && carry.start === start && carry.scanned >= start && carry.scanned <= end;
  const { bytes, textStart } = rangeSlice(file, on ? carry.scanned : start, end);
  const whole = bytes.lastIndexOf(10) + 1, queue = on ? [...carry.queue] : [];
  for (const line of bytes.subarray(0, whole).toString('utf8').split('\n')) {
    if (!line.includes('"queue-operation"')) continue;
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row?.type !== 'queue-operation') continue;
    const content = typeof row.content === 'string' ? row.content : null;
    const at = content === null ? -1 : queue.findIndex(item => item.content === content);
    if (row.operation === 'enqueue') queue.push({ content, timestamp: String(row.timestamp || '') });
    else if (row.operation === 'dequeue') queue.shift();
    else if (row.operation === 'remove') { if (at >= 0) queue.splice(at, 1); }
    else if (row.operation === 'popAll') { if (at >= 0) queue.splice(at, 1); else queue.length = 0; }
  }
  return { start, scanned: whole ? textStart + whole : on ? carry.scanned : start, queue };
}
// What the person typed, not notices other parts of Claude Code put in the queue.
function waitingRows(queue, since) {
  return queue.map((item, index) => ({ id: `waiting:${item.timestamp}:${index}`, text: cleanUserText(item.content), timestamp: item.timestamp }))
    .filter(row => row.text && !/^(?:<|\[SYSTEM NOTIFICATION)/u.test(row.text) && !(Date.parse(row.timestamp) < since)).slice(0, 20);
}

// The model the AI in this transcript uses now: the last one the file names,
// in file order. Claude: the result of "/model" ("Set model to `Opus 5.5`",
// written at once) or the model of a reply; Codex: its turn record (model and
// reasoning effort). `carry` goes on from an earlier scan, as above.
const SET_MODEL = /"content":"<local-command-stdout>(?:\\u001b\[[0-9;]*m)*Set model to (?:\\u001b\[[0-9;]*m)*`?([^`"\\<]{1,60}?)`?(?:\\u001b\[[0-9;]*m)*(?: and | for |<|\s\(|\\n)/u;
function claudeModelLabel(id) {
  const match = /^claude-(?:(\d+)-(\d+)-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2})(?=-|$))?)?/u.exec(id);
  if (!match) return id;
  const version = match[1] ? `${match[1]}.${match[2]}` : match[4] && match[4].length <= 2 ? [match[4], match[5]].filter(Boolean).join('.') : '';
  return `${match[3][0].toUpperCase()}${match[3].slice(1)}${version ? ` ${version}` : ''}`;
}
function lineModel(provider, line) {
  if (provider === 'codex') {
    if (!line.includes('"type":"turn_context"')) return '';
    try {
      const payload = JSON.parse(line)?.payload;
      if (typeof payload?.model !== 'string' || !payload.model) return '';
      return [payload.model, typeof payload.effort === 'string' ? payload.effort : ''].filter(Boolean).join(' · ').slice(0, 60);
    } catch { return ''; }
  }
  if (line.includes('Set model to') && line.includes('<local-command-stdout>')) {
    const match = SET_MODEL.exec(line);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  if (line.includes('"type":"assistant"') && !line.includes('"isSidechain":true')) {
    const match = /"model":"(claude-[a-z0-9.-]{1,60})"/u.exec(line);
    if (match) return claudeModelLabel(match[1]);
  }
  return '';
}
function modelFrom(provider, file, start, end, carry = null) {
  const on = carry && carry.start === start && carry.scanned >= start && carry.scanned <= end;
  const { bytes, textStart } = rangeSlice(file, on ? carry.scanned : start, end);
  const whole = bytes.lastIndexOf(10) + 1;
  let model = on ? carry.model : '';
  for (const line of bytes.subarray(0, whole).toString('utf8').split('\n')) {
    const found = lineModel(provider, line);
    if (found) model = found;
  }
  return { start, scanned: whole ? textStart + whole : on ? carry.scanned : start, model };
}

// The text of the lines that start inside [start, end) (the same rule as the
// parser's ranged read: a line belongs to the range it starts in).
function rangeText(file, start, end) {
  return rangeSlice(file, start, end).bytes.toString('utf8');
}

// rangeText, and the file position where the returned text begins.
function rangeSlice(file, start, end) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    end = Math.min(end, size); start = Math.max(0, Math.min(start, end));
    const parts = [];
    let position = start;
    const read = length => { const buffer = Buffer.alloc(length); const count = fs.readSync(fd, buffer, 0, length, position); return buffer.subarray(0, count); };
    if (end > start) { const chunk = read(end - start); parts.push(chunk); position += chunk.length; }
    while (position < size && !(parts.at(-1)?.length && parts.at(-1)[parts.at(-1).length - 1] === 10) && position - end < 32 * 1024 * 1024) {
      const chunk = read(Math.min(256 * 1024, size - position));
      if (!chunk.length) break;
      const newline = chunk.indexOf(10);
      parts.push(newline >= 0 ? chunk.subarray(0, newline + 1) : chunk);
      position += newline >= 0 ? newline + 1 : chunk.length;
      if (newline >= 0) break;
    }
    const bytes = Buffer.concat(parts);
    let skip = 0;
    if (start > 0) {
      const before = Buffer.alloc(1);
      fs.readSync(fd, before, 0, 1, start - 1);
      if (before[0] !== 10) { const newline = bytes.indexOf(10); skip = newline >= 0 ? newline + 1 : bytes.length; }
    }
    return { bytes: bytes.subarray(skip), textStart: start + skip };
  } finally { fs.closeSync(fd); }
}

// Inserts each queued message before the first row recorded after it.
function mergeQueued(messages, queued) {
  if (!queued.length) return messages || [];
  const output = [], rest = [...queued];
  for (const message of messages || []) {
    const at = Date.parse(message.timestamp);
    while (rest.length && Number.isFinite(at) && Date.parse(rest[0].timestamp) <= at) output.push(rest.shift());
    output.push(message);
  }
  return [...output, ...rest];
}

class TerminalConversation {
  constructor({ manager, monitor, completion, parsers = null, logs = null, switches = () => [], tailBytes = TAIL_BYTES, liveMaxBytes = LIVE_MAX_BYTES, pageBytes = PAGE_BYTES } = {}) {
    Object.assign(this, { manager, monitor, completion, parsers, logs, switches, tailBytes, liveMaxBytes, pageBytes });
    this.copies = new SwitchCopies();
    this.cache = new Map();
    this.pages = new Map();
    // The transcript last read for each terminal (when no log list is kept).
    this.current = new Map();
    // Which earlier Claude sessions each transcript is a copy of (see copiedFrom).
    this.lineage = new Map();
  }

  // Claude sometimes goes on in a new transcript that starts with a copy of the
  // one it wrote before (after /login, or in the middle of work): a
  // "derived-from" row names that session "via": "fork" or "branch", and the
  // copied rows keep their uuids. Read once per file, then only what was added.
  copiedFrom(entry) {
    if (entry?.provider !== 'claude' || typeof entry.file !== 'string') return [];
    const stat = (() => { try { return fs.statSync(entry.file); } catch { return null; } })();
    if (!stat?.isFile()) return [];
    let known = this.lineage.get(entry.file);
    if (known && known.size === stat.size) return known.ids;
    const from = known && known.size < stat.size ? Math.max(0, known.size - DERIVED_TAIL) : 0;
    const ids = new Set(known?.ids || []);
    let handle = null;
    try {
      handle = fs.openSync(entry.file, 'r');
      const chunk = Buffer.alloc(LINEAGE_CHUNK);
      let carry = '';
      for (let at = from; at < stat.size; at += LINEAGE_CHUNK) {
        const read = fs.readSync(handle, chunk, 0, Math.min(LINEAGE_CHUNK, stat.size - at), at);
        if (!read) break;
        const text = carry + chunk.toString('utf8', 0, read);
        const lines = text.split('\n');
        carry = lines.pop();
        if (carry.length > DERIVED_TAIL * 64) carry = '';
        for (const line of lines) {
          if (!line.includes('"derived-from"')) continue;
          try {
            const row = JSON.parse(line);
            if (row?.type !== 'derived-from' || !Array.isArray(row.sessions)) continue;
            for (const item of row.sessions.slice(0, 200)) if ((item?.via === 'fork' || item?.via === 'branch') && typeof item.id === 'string') ids.add(item.id);
          } catch { /* a cut or damaged line */ }
        }
      }
    } catch { /* unreadable: nothing is taken as copied */ } finally { if (handle !== null) try { fs.closeSync(handle); } catch { /* closed */ } }
    known = { size: stat.size, ids: [...ids] };
    this.lineage.delete(entry.file); this.lineage.set(entry.file, known);
    while (this.lineage.size > MAX_LINEAGE_FILES) this.lineage.delete(this.lineage.keys().next().value);
    return known.ids;
  }

  parser(provider) {
    if (!this.parsers) {
      const { parseClaude, parseCodex } = require('./agentMonitor');
      this.parsers = { claude: parseClaude, codex: parseCodex };
    }
    return this.parsers[provider];
  }

  // Chat rows of the lines that start inside [start, end) of one transcript.
  // `scan` ({ carry }) lets the live part carry its queued-message scan from
  // one read to the next; the scan's result is the same as a full rescan.
  parseRange(provider, file, stat, start, end, scan = null) {
    const session = this.parser(provider)({ file, mtimeMs: stat.mtimeMs, size: stat.size }, { fullHistory: true, thinking: true, maxBytes: this.liveMaxBytes, range: { start, end } });
    let messages = session?.messages;
    if (provider === 'claude') {
      try {
        const said = new Set((messages || []).filter(message => message.role === 'user').map(message => cleanUserText(message.text)));
        const queued = claudeQueuedFrom(file, start, end, scan?.carry);
        if (scan) scan.carry = queued.carry;
        messages = mergeQueued(messages, queued.rows.filter(row => !said.has(cleanUserText(row.text))));
      } catch { /* the parsed rows stand */ }
    }
    return provider === 'claude' ? this.withChanges(file, start, end, chatRows(messages)) : chatRows(messages);
  }

  // The latest part of a transcript, parsed again only when the file changed.
  live(provider, file, stat) {
    let cached = this.cache.get(file);
    if (cached && cached.key === `${stat.mtimeMs}:${stat.size}`) return cached;
    let anchor = cached && stat.size >= cached.size && stat.size - cached.anchor <= this.liveMaxBytes ? cached.anchor : Math.max(0, stat.size - this.tailBytes);
    // The log only grows, so the queued-message scan of the same part goes on
    // from where it stopped.
    const scan = { carry: cached && cached.anchor === anchor && stat.size >= cached.size ? cached.queued : null };
    cached = { key: `${stat.mtimeMs}:${stat.size}`, size: stat.size, anchor, rows: this.parseRange(provider, file, stat, anchor, stat.size, scan), queued: scan.carry,
      waiting: provider === 'claude' ? this.waiting(file, anchor, stat.size, cached && cached.anchor === anchor && stat.size >= cached.size ? cached.waiting : null) : null,
      model: this.model(provider, file, anchor, stat.size, cached && cached.anchor === anchor && stat.size >= cached.size ? cached.model : null) };
    this.cache.delete(file);
    this.cache.set(file, cached);
    while (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    return cached;
  }

  waiting(file, anchor, size, carry) {
    try { return claudeWaitingFrom(file, anchor, size, carry); } catch { return null; }
  }

  model(provider, file, anchor, size, carry) {
    try { return modelFrom(provider, file, anchor, size, carry); } catch { return carry; }
  }

  // An earlier part never changes (transcripts only grow), so it is kept.
  page(provider, file, stat, start, end) {
    const key = `${file}\n${start}\n${end}`;
    let rows = this.pages.get(key);
    if (!rows) {
      // Rows without their own id are numbered per part; keep them apart.
      rows = this.parseRange(provider, file, stat, start, end).map(row => /:m:\d+$/u.test(row.id) ? { ...row, id: `${row.id}@${start}` } : row);
      this.pages.set(key, rows);
      while (this.pages.size > MAX_PAGE_CACHE) this.pages.delete(this.pages.keys().next().value);
    } else { this.pages.delete(key); this.pages.set(key, rows); }
    return rows;
  }

  // The changes of the Claude account in a conversation (src/claudeAccountSwitch.js), the newest first.
  changes(file) { return changesBefore(this.switches(), path.basename(file, '.jsonl')); }
  // A line where the account changed. No transcript says so: it goes behind the
  // last message before the change, in the one part of the file that holds it.
  withChanges(file, start, end, rows) {
    for (const record of this.changes(file)) {
      if (record.after ? !rangeText(file, start, end).includes(`"uuid":"${record.after}"`) : start > 0) continue;
      const at = record.after ? rows.findIndex(row => Date.parse(row.timestamp) > record.at) : 0;
      // Some versions write the /exit that Whitebox typed for the change; the person did not say it.
      if (at >= 0 && record.after && rows[at].role === 'user' && rows[at].text === '/exit') rows = rows.filter((_row, index) => index !== at);
      rows = at < 0 ? [...rows, changeRow(record)] : [...rows.slice(0, at), changeRow(record), ...rows.slice(at)];
    }
    return rows;
  }
  // One transcript and those it goes on from with another account, as one
  // conversation: a first one whose whole text was copied is not read again, of
  // one copied from a compaction on only the part before that is.
  whole(entry) {
    const parts = [entry], used = [];
    let file = entry.file;
    for (const record of entry.provider === 'claude' ? this.changes(file) : []) {
      const copy = this.copies.check(record.to.file === file ? record : { ...record, to: { ...record.to, file } });
      if (!copy) break;
      used.push(record.from.sessionId); file = locateTranscript(record.from.file) || record.from.file;
      if (copy.until > 0) parts.push({ provider: 'claude', file, until: copy.until, copied: copy.uuids });
    }
    return { parts, used };
  }

  // This terminal's transcripts, newest first. An earlier transcript that a
  // later one carries as a copy (Claude's fork or branch) is the same
  // conversation, already read in the copy: it is left out, so no divider and
  // no row twice.
  transcripts(id, creationId) {
    const listed = this.logs ? this.logs.files(id, creationId) : [];
    const current = this.current.get(`${id}|${creationId}`);
    if (current && listed.at(-1)?.file !== current.file) listed.push(current);
    const copied = new Set(), out = [];
    for (const item of listed.reverse()) {
      if (item.provider === 'claude' && copied.has(path.basename(item.file, '.jsonl'))) continue;
      const { parts, used } = this.whole(item);
      out.push(...parts);
      for (const sessionId of [...this.copiedFrom(item), ...used]) copied.add(sessionId);
    }
    return out;
  }

  // Where reading back continues after `hidden` rows of the live part.
  cursorAfterLive(id, creationId, file, anchor, hidden) {
    if (hidden > 0) return encodeCursor({ h: fileKey(file), e: 'live', a: anchor, k: hidden });
    if (anchor > 0) return encodeCursor({ h: fileKey(file), e: anchor, k: -1 });
    const older = this.transcripts(id, creationId).find(item => item.file !== file);
    return older ? encodeCursor(before(older)) : null;
  }

  async read({ id, creationId, revision = '', limit = LIVE_MESSAGES, from = '' } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId) throw new Error('올바른 터미널이 필요합니다.');
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== creationId || live.status !== 'running') return { available: false, reason: 'session' };
    const child = exactProcess(live, await scanProcesses(this.monitor));
    if (!child || !CHAT_PROVIDERS.has(child.provider)) return { available: false, reason: 'provider', provider: child?.provider || '' };
    const observed = await this.completion.observe(child);
    let file = observed?.source?.file || '', moved = null;
    let stat = file ? await fs.promises.stat(file).catch(() => null) : null;
    if (stat?.isFile()) {
      this.current.set(`${id}|${creationId}`, { file, provider: child.provider });
      this.logs?.remember({ id, creationId, provider: child.provider, file });
    } else {
      // The AI's own log can be out of sight for a while: Claude rewrites its
      // session file, an idle Codex holds no log open (after Whitebox restarts
      // too). The transcript this same terminal's AI wrote last stands in.
      // Another Claude account since the last message: its copy of the conversation is
      // written with the next one, and until then the change ends the first transcript.
      const change = child.provider === 'claude' ? this.switches().findLast(item => item.terminalId === id) : null;
      moved = change && !locateTranscript(change.to.file) ? change : null;
      const last = moved && !moved.fresh ? { file: locateTranscript(moved.from.file) || moved.from.file } : this.transcripts(id, creationId).find(item => item.provider === child.provider);
      stat = last ? await fs.promises.stat(last.file).catch(() => null) : null;
      file = stat?.isFile() ? last.file : '';
      if (!file && moved) return { available: true, provider: child.provider, providerPid: child.pid, revision: moved.id, working: false, waiting: [], model: '', liveFrom: '', older: null, truncated: false, messages: [changeRow(moved)], ...(revision === moved.id ? { unchanged: true } : {}) };
      if (!file) return { available: false, reason: 'log', provider: child.provider };
    }
    const next = `${child.provider}:${child.pid}:${fileKey(file)}:${stat.mtimeMs}:${stat.size}${moved ? `:${moved.id}` : ''}`;
    const base = { available: true, provider: child.provider, providerPid: child.pid, revision: next, working: observed.available && observed.state === 'working' };
    if (revision === next) return { ...base, unchanged: true };
    const newest = this.live(child.provider, file, stat), part = moved ? { ...newest, rows: [...newest.rows, changeRow(moved)] } : newest;
    // Only while it works, and only what was typed to this run of the AI.
    base.waiting = base.working && part.waiting ? waitingRows(part.waiting.queue, Date.parse(child.startedAt) || 0) : [];
    // The model it uses now, for the chat's model chip ('' until the transcript names one).
    base.model = part.model?.model || '';
    const count = Math.max(1, Math.min(LIVE_MESSAGES, Number(limit) || LIVE_MESSAGES));
    // A reader holding earlier rows asks from the first live row it shows, so
    // nothing between them and the newest rows is skipped.
    if (from) {
      const index = part.rows.findIndex(row => row.id === from);
      if (index >= 0 && part.rows.length - index <= MAX_FROM_MESSAGES) return { ...base, from, liveFrom: from, messages: part.rows.slice(index) };
    }
    let messages = part.rows.slice(-count);
    // The first row of the live part: a reader that goes on to hold earlier rows asks from it.
    const liveFrom = messages[0]?.id || '';
    let older = this.cursorAfterLive(id, creationId, file, part.anchor, part.rows.length - messages.length);
    // A live part of a few long tool rows holds fewer rows than asked: earlier parts fill it.
    if (messages.length < count && older) {
      const back = await this.back(this.transcripts(id, creationId), decodeCursor(older), count - messages.length);
      messages = [...back.messages, ...messages];
      older = back.position ? encodeCursor(back.position) : null;
    }
    return { ...base, ...(from ? { gap: true } : {}), liveFrom, messages, older, truncated: Boolean(older) };
  }

  // Up to `limit` rows before `cursor`, oldest first, and where to go on from
  // there (null at the start of the terminal's first conversation). Between two
  // transcripts comes a divider row.
  async older({ id, creationId, cursor, limit = 150 } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId) throw new Error('올바른 터미널이 필요합니다.');
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== creationId) return { messages: [], older: null, reason: 'session' };
    const position = decodeCursor(cursor);
    if (!position) return { messages: [], older: null, reason: 'cursor' };
    const want = Math.max(1, Math.min(LIVE_MESSAGES, Number(limit) || 150));
    const back = await this.back(this.transcripts(id, creationId), position, want);
    return { messages: back.messages, older: back.position ? encodeCursor(back.position) : null };
  }

  // Reads back from `position` through `files` (newest first) until `want` rows.
  async back(files, position, want) {
    let out = [];
    for (let pages = 0; position && pages < MAX_PAGES_PER_READ; pages += 1) {
      const index = files.findIndex(item => fileKey(item.file) === position.h);
      const entry = files[index];
      if (!entry) { position = null; break; }
      const found = await fs.promises.stat(entry.file).catch(() => null), stat = found && entry.until ? { mtimeMs: found.mtimeMs, size: Math.min(found.size, entry.until), isFile: () => found.isFile() } : found;
      if (!stat?.isFile()) { position = this.next(files, index); continue; }
      if (position.d) { out = [divider(files[index - 1] || entry), ...out]; position = { ...position, d: 0 }; if (out.length >= want) break; }
      // The live part from its start: the rows keep their numbers while the file grows.
      const start = position.e === 'live' ? Math.max(0, Number(position.a) || 0) : Math.max(0, (position.e == null ? stat.size : Math.min(stat.size, position.e)) - this.pageBytes);
      const end = position.e === 'live' ? Math.min(stat.size, start + this.liveMaxBytes) : position.e == null ? stat.size : Math.min(stat.size, position.e);
      const cached = position.e === 'live' ? this.cache.get(entry.file) : null;
      const all = cached && cached.anchor === start ? cached.rows : this.page(entry.provider, entry.file, stat, start, end);
      const rows = entry.copied ? all.filter(row => !entry.copied.has(row.id.slice(0, 36))) : all;
      const upTo = position.k >= 0 ? Math.min(position.k, rows.length) : rows.length;
      const take = Math.min(upTo, want - out.length);
      out = [...rows.slice(upTo - take, upTo), ...out];
      if (upTo - take > 0) { position = { h: position.h, e: position.e, a: position.a, k: upTo - take }; break; }
      if (start > 0) { position = { h: position.h, e: start, k: -1 }; if (out.length >= want) break; continue; }
      position = this.next(files, index);
      if (position && out.length >= want) break;
    }
    return { messages: out, position };
  }

  // The whole of one tool row (its input and output) or thinking row, read from
  // this terminal's transcripts when the chat opens it.
  async detail({ id, creationId, rowId } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId) throw new Error('올바른 터미널이 필요합니다.');
    if (typeof rowId !== 'string' || !rowId || rowId.length > 300) return { available: false, reason: 'row' };
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== creationId) return { available: false, reason: 'session' };
    for (const entry of this.transcripts(id, creationId)) {
      let bytes;
      try { bytes = await fs.promises.readFile(entry.file); } catch { continue; }
      const found = entry.provider === 'codex' ? codexDetail(bytes, rowId) : claudeDetail(bytes, rowId);
      if (found) return { available: true, ...clipDetail(found) };
    }
    return { available: false, reason: 'row' };
  }

  // One tool call's name and input as the AI sent them, uncut: the code it
  // wrote, for 답 속 정책 링크 (src/chatCodePolicy.js). Null when not found.
  async toolInput({ id, creationId, rowId } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId || typeof rowId !== 'string' || !rowId || rowId.length > 300) return null;
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== creationId) return null;
    for (const entry of this.transcripts(id, creationId)) {
      let bytes;
      try { bytes = await fs.promises.readFile(entry.file); } catch { continue; }
      const found = entry.provider === 'codex' ? codexToolInput(bytes, rowId) : claudeToolInput(bytes, rowId);
      if (found) return { provider: entry.provider === 'codex' ? 'codex' : 'claude', ...found };
    }
    return null;
  }

  // After the start of one transcript: the end of the one before it, behind a divider.
  next(files, index) {
    return files[index + 1] ? before(files[index + 1]) : null;
  }
}

// The JSON line holding `needle`, searched from byte `from`.
function lineWith(bytes, needle, from = 0) {
  const at = bytes.indexOf(needle, from);
  if (at < 0) return null;
  const start = bytes.lastIndexOf(10, at) + 1;
  let end = bytes.indexOf(10, at);
  if (end < 0) end = bytes.length;
  try { return { row: JSON.parse(bytes.subarray(start, end).toString('utf8')), end }; } catch { return null; }
}
const jsonText = value => typeof value === 'string' ? value : JSON.stringify(value, null, 2);
// A tool's output as text: Claude keeps text blocks (and images) in a list.
function outputText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : jsonText(content);
  return content.map(item => typeof item === 'string' ? item : typeof item?.text === 'string' ? item.text : /image/u.test(String(item?.type || '')) ? '[이미지]' : jsonText(item)).join('\n');
}
// A tool's input as the person would read it: the command when it is one.
function inputText(input) {
  if (typeof input === 'string') {
    try { return inputText(JSON.parse(input)); } catch { return input; }
  }
  if (!input || typeof input !== 'object') return '';
  if (typeof input.command === 'string' && Object.keys(input).every(key => ['command', 'description', 'timeout', 'run_in_background'].includes(key))) return input.command;
  if (Array.isArray(input.command) && input.command.every(part => typeof part === 'string')) return input.command.join(' ');
  if (typeof input.cmd === 'string' && Object.keys(input).length <= 4) return input.cmd;
  // Claude's Code Mode: the script it ran.
  if (typeof input.code === 'string' && Object.keys(input).every(key => ['code', 'description'].includes(key))) return input.code;
  return jsonText(input);
}
// Claude rows are "<line uuid>:<content index>".
function claudeDetail(bytes, rowId) {
  const match = rowId.match(/^([0-9a-f-]{36}):(\d+)$/u);
  if (!match) return null;
  const found = lineWith(bytes, `"uuid":"${match[1]}"`);
  const item = found?.row?.message?.content?.[Number(match[2])];
  if (!item) return null;
  if (item.type === 'thinking') return { kind: 'thinking', text: String(item.thinking || '') };
  if (item.type !== 'tool_use') return null;
  // The output is in the next user row naming the call (other records repeat it).
  let block = null, made = null;
  for (let from = found.end; typeof item.id === 'string' && item.id && !block;) {
    const next = lineWith(bytes, `"tool_use_id":"${item.id}"`, from);
    if (!next) break;
    const content = next.row?.type === 'user' && Array.isArray(next.row.message?.content) ? next.row.message.content : [];
    block = content.find(part => part?.type === 'tool_result' && part.tool_use_id === item.id) || null;
    // A call made by Code Mode's script: its output is only in this field.
    if (block && next.row.isVirtual && !block.content) made = next.row.toolUseResult;
    from = next.end;
  }
  const printed = made && typeof made === 'object' ? [made.stdout, made.stderr, made.file?.content].filter(text => typeof text === 'string' && text).join('\n') : typeof made === 'string' ? made : '';
  return { kind: 'tool', input: inputText(item.input), output: block ? printed || outputText(block.content) : null, failed: block?.is_error === true };
}
// Codex rows are "<call id>" or "<call id>:<n>" (the nth call of a code-mode cell).
function codexDetail(bytes, rowId) {
  const match = rowId.match(/^(.+?)(?::(\d+))?$/u);
  const callId = match?.[1] || '';
  if (!callId || callId.includes('"')) return null;
  let found = null;
  for (let from = 0; ;) {
    const next = lineWith(bytes, `"call_id":"${callId}"`, from);
    if (!next) break;
    if (/_call$/u.test(String(next.row?.payload?.type || ''))) { found = next; break; }
    from = next.end;
  }
  if (!found) return null;
  const payload = found.row.payload;
  let input = payload.arguments ?? payload.input ?? '';
  const index = Number(match[2] || 0);
  if (payload.type !== 'function_call' && typeof payload.input === 'string' && !/^\s*\{/u.test(payload.input)) {
    const calls = codeModeCalls(payload.input);
    if (calls[index]) input = calls[index].text;
  }
  let output = null;
  for (let from = found.end; ;) {
    const next = lineWith(bytes, `"call_id":"${callId}"`, from);
    if (!next) break;
    if (/_output$/u.test(String(next.row?.payload?.type || ''))) {
      const raw = next.row.payload.output;
      let value = raw;
      if (typeof raw === 'string') { try { const parsed = JSON.parse(raw); if (parsed && typeof parsed.output === 'string') value = parsed.output; } catch { /* plain text */ } }
      output = outputText(value);
      break;
    }
    from = next.end;
  }
  return { kind: 'tool', input: inputText(input), output, failed: false };
}
function claudeToolInput(bytes, rowId) {
  const match = rowId.match(/^([0-9a-f-]{36}):(\d+)$/u);
  const item = match && lineWith(bytes, `"uuid":"${match[1]}"`)?.row?.message?.content?.[Number(match[2])];
  return item?.type === 'tool_use' ? { name: String(item.name || ''), input: item.input ?? null } : null;
}
function codexToolInput(bytes, rowId) {
  const match = rowId.match(/^(.+?)(?::(\d+))?$/u);
  const callId = match?.[1] || '';
  if (!callId || callId.includes('"')) return null;
  for (let from = 0; ;) {
    const next = lineWith(bytes, `"call_id":"${callId}"`, from);
    if (!next) return null;
    const payload = next.row?.payload;
    if (/_call$/u.test(String(payload?.type || ''))) {
      let input = payload.arguments ?? payload.input ?? '';
      if (payload.type !== 'function_call' && typeof payload.input === 'string' && !/^\s*\{/u.test(payload.input)) {
        const call = codeModeCalls(payload.input)[Number(match[2] || 0)];
        if (call) return { name: String(call.name || ''), input: call.text };
      }
      return { name: String(payload.name || ''), input };
    }
    from = next.end;
  }
}
// A detail field over DETAIL_MAX_CHARS is cut, and says how long it was.
function clipDetail(found) {
  const out = { ...found };
  for (const key of ['input', 'output', 'text']) {
    if (typeof out[key] !== 'string' || out[key].length <= DETAIL_MAX_CHARS) continue;
    out[`${key}Length`] = out[key].length;
    out[key] = out[key].slice(0, DETAIL_MAX_CHARS);
  }
  return out;
}

// Reading goes on at the end of this one; the same conversation has no divider.
const before = entry => ({ h: fileKey(entry.file), e: null, k: -1, d: entry.until ? 0 : 1 });
// The two accounts' names as they were then; the screen knows the newer ones by id.
const changeRow = ({ id, at, from, to }) => ({ id: `account-switch:${id}`, role: 'event', kind: 'account-switch', text: '', title: '', timestamp: new Date(at).toISOString(),
  from: { account: from.account, name: from.name }, to: { account: to.account, name: to.name } });
// Where an earlier transcript ends and a later one (after /clear or a restart) begins.
function divider(entry) {
  return { id: `divider:${fileKey(entry?.file || '')}`, role: 'divider', text: '', title: '', timestamp: '' };
}

function encodeCursor(position) { return Buffer.from(JSON.stringify(position)).toString('base64url'); }
function decodeCursor(value) {
  if (typeof value !== 'string' || !value || value.length > 600) return null;
  try {
    const position = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (typeof position?.h !== 'string' || !/^[A-Za-z0-9_-]{16}$/u.test(position.h)) return null;
    if (!(position.e === 'live' || position.e === null || Number.isSafeInteger(position.e) && position.e >= 0)) return null;
    if (!Number.isSafeInteger(position.k) || position.k < -1) return null;
    if (position.e === 'live' && !(Number.isSafeInteger(position.a) && position.a >= 0)) return null;
    return { h: position.h, e: position.e, a: position.a, k: position.k, d: position.d ? 1 : 0 };
  } catch { return null; }
}

module.exports = { TerminalConversation, claudeModelLabel, lineModel, modelFrom, claudeDetail, codexDetail, claudeToolInput, codexToolInput, chatRows, cleanUserText, claudeQueued, claudeQueuedFrom, mergeQueued, encodeCursor, decodeCursor, claudeWaitingFrom, waitingRows };
