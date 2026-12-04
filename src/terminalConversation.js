'use strict';

// The conversation behind one terminal, for its chat pane and the phone: the
// exact Claude or Codex process running in the terminal, its own transcript
// file, and the user, assistant and tool rows parsed from it. The latest part
// is read on every change; earlier parts are read on request, a few megabytes
// at a time going back to the start of the file and then on through the
// transcripts the same terminal used before (/clear, a restarted AI), so the
// chat can be scrolled back to the first conversation in the terminal.
// Thinking and tool output are never included.
const fs = require('fs');
const crypto = require('crypto');
const { exactProcess } = require('./terminalReview');
const { scanProcesses } = require('./processMonitor');
const { clipToolText } = require('./agentMonitor/codexCodeMode');

const CHAT_PROVIDERS = new Set(['claude', 'codex']);
// The latest part, read again whenever the log grows. 8 MB parses in well under
// 0.1 s; the part keeps its start while it grows to LIVE_MAX_BYTES, so the rows a
// reader scrolled back to keep their place, then starts again 8 MB from the end.
const TAIL_BYTES = 8 * 1024 * 1024;
const LIVE_MAX_BYTES = 16 * 1024 * 1024;
// Earlier parts are read this much at a time; they never change, so they are cached.
const PAGE_BYTES = 4 * 1024 * 1024;
const MAX_PAGES_PER_READ = 40;
// Rows the chat pane gets by default; the phone asks for fewer.
const LIVE_MESSAGES = 300;
const MAX_FROM_MESSAGES = 3000;
const MAX_CACHE = 16;
const MAX_PAGE_CACHE = 24;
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
function eventOf(message) {
  if (message.role !== 'user') return null;
  const text = String(message.text || '');
  if (STOPPED.test(text)) return { kind: 'stopped', text: '' };
  if (/^\s*<bash-(?:stdout|stderr)>/u.test(text)) return { kind: 'output', text: [tagged(text, 'bash-stdout'), tagged(text, 'bash-stderr')].filter(part => part.trim()).join('\n').trim().slice(0, 4000) };
  return null;
}
function chatRows(messages) {
  const rows = [];
  for (const message of messages || []) {
    if (!['user', 'assistant', 'tool'].includes(message.role)) continue;
    const event = eventOf(message);
    if (event) { rows.push({ id: String(message.id || rows.length), role: 'event', kind: event.kind, text: event.text, title: '', timestamp: message.timestamp || '' }); continue; }
    const text = message.role === 'user' ? cleanUserText(message.text) : String(message.text || '').trim();
    if (!text && message.role !== 'tool') continue;
    // The parser also turns Claude's "last-prompt" record into a user row; the
    // same words right after the real request are that record, not a new turn.
    const previous = rows.at(-1);
    if (message.role === 'user' && previous?.role === 'user' && previous.text === text) continue;
    rows.push({
      id: String(message.id || rows.length),
      role: message.role,
      // A long patch keeps its file lines so the chat can count every file.
      text: message.role === 'tool' ? clipToolText(text, 600) : text,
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
      if (item?.type !== 'queued_command' || typeof item.prompt !== 'string' || row.isSidechain) continue;
      if (item.origin?.kind && item.origin.kind !== 'human' || item.commandMode && item.commandMode !== 'prompt') continue;
      const typed = Date.parse(row.timestamp);
      const at = Math.max(Number.isFinite(typed) ? typed : 0, latest);
      rows.push({ id: `queued:${row.uuid || rows.length}`, role: 'user', text: item.prompt, timestamp: at ? new Date(at).toISOString() : '' });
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
  constructor({ manager, monitor, completion, parsers = null, logs = null, tailBytes = TAIL_BYTES, liveMaxBytes = LIVE_MAX_BYTES, pageBytes = PAGE_BYTES } = {}) {
    Object.assign(this, { manager, monitor, completion, parsers, logs, tailBytes, liveMaxBytes, pageBytes });
    this.cache = new Map();
    this.pages = new Map();
    // The transcript last read for each terminal (when no log list is kept).
    this.current = new Map();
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
    const session = this.parser(provider)({ file, mtimeMs: stat.mtimeMs, size: stat.size }, { fullHistory: true, maxBytes: this.liveMaxBytes, range: { start, end } });
    let messages = session?.messages;
    if (provider === 'claude') {
      try {
        const said = new Set((messages || []).filter(message => message.role === 'user').map(message => cleanUserText(message.text)));
        const queued = claudeQueuedFrom(file, start, end, scan?.carry);
        if (scan) scan.carry = queued.carry;
        messages = mergeQueued(messages, queued.rows.filter(row => !said.has(cleanUserText(row.text))));
      } catch { /* the parsed rows stand */ }
    }
    return chatRows(messages);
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
      waiting: provider === 'claude' ? this.waiting(file, anchor, stat.size, cached && cached.anchor === anchor && stat.size >= cached.size ? cached.waiting : null) : null };
    this.cache.delete(file);
    this.cache.set(file, cached);
    while (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    return cached;
  }

  waiting(file, anchor, size, carry) {
    try { return claudeWaitingFrom(file, anchor, size, carry); } catch { return null; }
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

  // This terminal's transcripts, newest first.
  transcripts(id, creationId) {
    const listed = this.logs ? this.logs.files(id, creationId) : [];
    const current = this.current.get(`${id}|${creationId}`);
    if (current && listed.at(-1)?.file !== current.file) listed.push(current);
    return listed.reverse();
  }

  // Where reading back continues after `hidden` rows of the live part.
  cursorAfterLive(id, creationId, file, anchor, hidden) {
    if (hidden > 0) return encodeCursor({ h: fileKey(file), e: 'live', a: anchor, k: hidden });
    if (anchor > 0) return encodeCursor({ h: fileKey(file), e: anchor, k: -1 });
    const older = this.transcripts(id, creationId).find(item => item.file !== file);
    return older ? encodeCursor({ h: fileKey(older.file), e: null, k: -1, d: 1 }) : null;
  }

  async read({ id, creationId, revision = '', limit = LIVE_MESSAGES, from = '' } = {}) {
    if (!safeId(id) || typeof creationId !== 'string' || !creationId) throw new Error('올바른 터미널이 필요합니다.');
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== creationId || live.status !== 'running') return { available: false, reason: 'session' };
    const child = exactProcess(live, await scanProcesses(this.monitor));
    if (!child || !CHAT_PROVIDERS.has(child.provider)) return { available: false, reason: 'provider', provider: child?.provider || '' };
    const observed = await this.completion.observe(child);
    let file = observed?.source?.file || '';
    let stat = file ? await fs.promises.stat(file).catch(() => null) : null;
    if (stat?.isFile()) {
      this.current.set(`${id}|${creationId}`, { file, provider: child.provider });
      this.logs?.remember({ id, creationId, provider: child.provider, file });
    } else {
      // The AI's own log can be out of sight for a while: Claude rewrites its
      // session file, an idle Codex holds no log open (after Whitebox restarts
      // too). The transcript this same terminal's AI wrote last stands in.
      const last = this.transcripts(id, creationId).find(item => item.provider === child.provider);
      stat = last ? await fs.promises.stat(last.file).catch(() => null) : null;
      if (!stat?.isFile()) return { available: false, reason: 'log', provider: child.provider };
      file = last.file;
    }
    const next = `${child.provider}:${child.pid}:${fileKey(file)}:${stat.mtimeMs}:${stat.size}`;
    const base = { available: true, provider: child.provider, providerPid: child.pid, revision: next, working: observed.available && observed.state === 'working' };
    if (revision === next) return { ...base, unchanged: true };
    const part = this.live(child.provider, file, stat);
    // Only while it works, and only what was typed to this run of the AI.
    base.waiting = base.working && part.waiting ? waitingRows(part.waiting.queue, Date.parse(child.startedAt) || 0) : [];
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
      const stat = await fs.promises.stat(entry.file).catch(() => null);
      if (!stat?.isFile()) { position = this.next(files, index); continue; }
      if (position.d) { out = [divider(files[index - 1] || entry), ...out]; position = { ...position, d: 0 }; if (out.length >= want) break; }
      // The live part from its start: the rows keep their numbers while the file grows.
      const start = position.e === 'live' ? Math.max(0, Number(position.a) || 0) : Math.max(0, (position.e == null ? stat.size : Math.min(stat.size, position.e)) - this.pageBytes);
      const end = position.e === 'live' ? Math.min(stat.size, start + this.liveMaxBytes) : position.e == null ? stat.size : Math.min(stat.size, position.e);
      const cached = position.e === 'live' ? this.cache.get(entry.file) : null;
      const rows = cached && cached.anchor === start ? cached.rows : this.page(entry.provider, entry.file, stat, start, end);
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

  // After the start of one transcript: the end of the one before it, behind a divider.
  next(files, index) {
    const before = files[index + 1];
    return before ? { h: fileKey(before.file), e: null, k: -1, d: 1 } : null;
  }
}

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

module.exports = { TerminalConversation, chatRows, cleanUserText, claudeQueued, claudeQueuedFrom, mergeQueued, encodeCursor, decodeCursor, claudeWaitingFrom, waitingRows };
