'use strict';
// A chat that changed its Claude account goes on in a second transcript that
// begins with a copy of the first (src/claudeAccountSwitch.js). Which of the two
// a list, a total or the chat reads is decided from the files themselves: only a
// copy that is there and holds the last message of the first stands for it. When
// the second file is deleted, the first is back on its own.
//
// After a /compact Claude copies only what follows it. The part before (`until`,
// a place in the first file) then exists in the first transcript alone.
const fs = require('fs');

const CHUNK = 4 * 1024 * 1024, TAIL = 4 * 1024 * 1024, MAX_KNOWN = 200;
const UUID = /"uuid":"([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"/u;
const statOf = file => { try { const stat = fs.statSync(file); return stat.isFile() ? stat : null; } catch { return null; } };

// Calls `line(text, offset)` for each whole line until it returns true.
function eachLine(file, line, end = Infinity) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = Math.min(end, fs.fstatSync(fd).size), chunk = Buffer.alloc(Math.min(CHUNK, size || 1));
    let rest = Buffer.alloc(0), start = 0;
    for (let at = 0; at < size;) {
      const read = fs.readSync(fd, chunk, 0, Math.min(chunk.length, size - at), at);
      if (!read) break;
      at += read;
      const bytes = rest.length ? Buffer.concat([rest, chunk.subarray(0, read)]) : chunk.subarray(0, read);
      let from = 0;
      for (let to = bytes.indexOf(10); to >= 0; to = bytes.indexOf(10, from)) {
        if (line(bytes.toString('utf8', from, to), start + from)) return;
        from = to + 1;
      }
      rest = Buffer.from(bytes.subarray(from)); start += from;
    }
  } finally { fs.closeSync(fd); }
}
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
// One request to the model is several rows; the largest count is the whole one.
function countUsage(text, requests, usageOf) {
  if (!usageOf || !text.includes('"usage"') || !text.includes('"type":"assistant"')) return;
  const row = parse(text);
  if (row?.type !== 'assistant' || !row.message?.usage) return;
  const key = row.requestId || row.message.id || row.uuid, usage = usageOf(row.message.usage), before = requests.get(key);
  if (!before || usage.total >= before.total) requests.set(key, usage);
}

class SwitchCopies {
  // `usageOf(raw)`: Claude's usage numbers as the caller sums them; without it none are read.
  constructor({ usageOf = null } = {}) { this.usageOf = usageOf; this.known = new Map(); }
  // { until, uuids, copied, older, wentOn }, or null while the copy does not stand
  // for the first transcript. `copied` and `older` are usage of the shared part and
  // of the part only the first has; `wentOn`: the first was used again by itself.
  check(record) {
    if (!record.after || !record.from.file || !record.to.file) return null;
    const to = statOf(record.to.file), from = statOf(record.from.file);
    if (!to) return null;
    const key = `${to.ino}:${to.birthtimeMs}`, known = this.known.get(record.id);
    let copy = known?.key === key && (known.found || known.size === to.size) ? known : null;
    try {
      if (!copy) {
        copy = { key, size: to.size, found: false, uuids: new Set(), requests: new Map(), until: 0, older: [] };
        eachLine(record.to.file, text => {
          const uuid = UUID.exec(text)?.[1];
          if (uuid) copy.uuids.add(uuid);
          countUsage(text, copy.requests, this.usageOf);
          copy.found = uuid === record.after || text.includes(`"uuid":"${record.after}"`) && parse(text)?.uuid === record.after;
          return copy.found;
        });
        if (copy.found && from) this.before(record.from.file, copy);
        this.known.delete(record.id); this.known.set(record.id, copy);
        if (this.known.size > MAX_KNOWN) this.known.delete(this.known.keys().next().value);
      }
      if (!copy.found) return null;
      if (from && copy.fromSize !== from.size) { copy.fromSize = from.size; copy.wentOn = lastMessage(record.from.file, from.size) !== record.after; }
    } catch { return null; }
    return { until: from ? copy.until : 0, uuids: copy.uuids, copied: [...copy.requests.values()], older: from ? copy.older : [], wentOn: Boolean(from && copy.wentOn) };
  }
  // The part of the first transcript before the first row that was copied.
  before(file, copy) {
    const requests = new Map();
    eachLine(file, (text, offset) => {
      const uuid = UUID.exec(text)?.[1];
      if (uuid && copy.uuids.has(uuid)) { copy.until = offset; return true; }
      countUsage(text, requests, this.usageOf);
      return false;
    });
    // Rows without an id before the first message are no part of their own.
    let messages = false;
    if (copy.until) eachLine(file, text => { messages = UUID.test(text); return messages; }, copy.until);
    if (!messages) copy.until = 0;
    // Claude may copy an answer from before the compaction too.
    copy.older = [...requests].filter(([id]) => !copy.requests.has(id)).map(([, usage]) => usage);
  }
}
function lastMessage(file, size) {
  const fd = fs.openSync(file, 'r');
  try {
    const length = Math.min(size, TAIL), bytes = Buffer.alloc(length);
    fs.readSync(fd, bytes, 0, length, size - length);
    for (const text of bytes.toString('utf8').split('\n').reverse()) {
      if (!/"type":"(?:user|assistant)"/u.test(text)) continue;
      const row = parse(text);
      if (row && ['user', 'assistant'].includes(row.type) && row.uuid && !row.isSidechain && !row.isMeta) return row.uuid;
    }
  } finally { fs.closeSync(fd); }
  return '';
}
const sessionOf = record => record.to.sessionId;
// The change that led to this conversation, the newest first, then the ones before it.
function changesBefore(records, sessionId) {
  const chain = [], used = new Set();
  for (let id = sessionId; id && !used.has(id);) {
    used.add(id);
    const record = records.findLast(item => sessionOf(item) === id);
    if (!record) break;
    chain.push(record); id = record.from.sessionId;
  }
  return chain;
}

// The lists of the app (src/agentMonitor.js): a conversation that went on with
// another account is one entry, its helpers belong to it, and its usage counts once.
function foldSwitched(sessions, records, copies, sumUsage) {
  if (!records.length) return sessions;
  const byId = new Map(sessions.map(session => [session.id, session])), gone = new Set();
  // The oldest change first, so a total passes along A → B → A.
  for (const record of [...records].sort((a, b) => a.at - b.at)) {
    const from = byId.get(`claude:${record.from.sessionId}`), to = byId.get(`claude:${record.to.sessionId}`);
    if (!from || !to || from === to) continue;
    const copy = copies.check(record);
    if (!copy) continue;
    if (copy.wentOn) { to.ownUsage = less(to.ownUsage || to.usage, sumUsage(copy.copied)); continue; }
    if (copy.older.length || from.carriedUsage) { to.carriedUsage = sumUsage([...copy.older, ...(from.carriedUsage ? [from.carriedUsage] : [])]); to.usage = sumUsage([to.usage, to.carriedUsage]); }
    // What an account before this one shares with a conversation that is still listed.
    if (from.ownUsage) to.ownUsage = less(to.usage, less(from.usage, from.ownUsage));
    if (Date.parse(from.startedAt) < Date.parse(to.startedAt)) to.startedAt = from.startedAt;
    gone.add(from.id);
    for (const session of sessions) if (session.parentId === from.id) session.parentId = to.id;
  }
  return sessions.filter(session => !gone.has(session.id));
}
const less = (usage, part) => Object.fromEntries(Object.entries(usage || {}).map(([key, value]) => [key, typeof value === 'number' ? Math.max(0, value - (part[key] || 0)) : value]));

module.exports = { SwitchCopies, changesBefore, foldSwitched };
