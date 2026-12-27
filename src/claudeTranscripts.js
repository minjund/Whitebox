'use strict';
// Where Claude Code keeps a conversation: <home>/projects/<folder>/<session id>.jsonl.
// The folder is named after the session's working folder, but not always as
// expected (seen with 2.1.357): a name over 200 characters is cut and gets a
// hash, and /cd or a worktree moves the file, on /exit even back again. The
// session id is the one sure part, so a file that is not where it should be is
// looked for by it.
const fs = require('fs');
const path = require('path');

const CHUNK = 4 * 1024 * 1024, MAX_NAME = 200;
const transcriptFile = (home, { cwd, sessionId }) => path.join(home, 'projects', cwd.replace(/[^a-zA-Z0-9]/gu, '-'), `${sessionId}.jsonl`);
const parse = text => { try { return JSON.parse(text); } catch { return null; } };

// null when it is not there; a name too long for the disk cannot be there either.
function fileStat(file) {
  try { const found = fs.statSync(file, { throwIfNoEntry: false }); return found?.isFile() ? found : null; }
  catch (error) { if (error.code === 'ENAMETOOLONG') return null; throw error; }
}

// The file of this name now, or '' when there is none. Throws when that cannot
// be told: a folder that cannot be read may hold it.
function findTranscript(file) {
  if (fileStat(file)) return file;
  const projects = path.dirname(path.dirname(file));
  let folders = [];
  try { folders = fs.readdirSync(projects); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return folders.map(name => path.join(projects, name, path.basename(file))).map(item => ({ item, at: fileStat(item)?.mtimeMs })).filter(item => item.at !== undefined)
    .sort((a, b) => b.at - a.at)[0]?.item || '';
}
// The same for readers that ask on every refresh, about files that may be gone
// for good: one look through the folders answers for all of them, and the next
// one waits the longer the more folders there are. '' also when unreadable.
const looks = new Map(); // projects folder -> { until, files }
function locateTranscript(file, now = Date.now()) {
  try { if (fileStat(file)) return file; } catch { return ''; }
  const projects = path.dirname(path.dirname(file));
  let look = looks.get(projects);
  if (!look || look.until <= now) {
    const began = performance.now(), files = new Map();
    let folders = []; try { folders = fs.readdirSync(projects); } catch { /* No such home any more. */ }
    for (const folder of folders) try { for (const name of fs.readdirSync(path.join(projects, folder))) if (name.endsWith('.jsonl')) files.set(name, path.join(projects, folder, name)); } catch { /* Not a folder. */ }
    look = { until: now + Math.min(60_000, Math.max(2_000, (performance.now() - began) * 100)), files };
    looks.set(projects, look);
  }
  const found = look.files.get(path.basename(file));
  try { return found && fileStat(found) ? found : ''; } catch { return ''; }
}

// Of a running Claude, whose own note names its present folder: only a cut name
// has to be looked for, among the folders that begin the same.
function runningTranscript(home, metadata) {
  const file = transcriptFile(home, metadata), name = path.basename(path.dirname(file)), projects = path.join(home, 'projects');
  if (name.length <= MAX_NAME) return file;
  try {
    return fs.readdirSync(projects).filter(item => item.startsWith(`${name.slice(0, MAX_NAME)}-`)).map(item => path.join(projects, item, path.basename(file))).find(fileStat) || file;
  } catch { return file; }
}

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

// A row of the conversation itself. A command that Claude Code answers by itself
// (/effort, and /exit in some versions) leaves rows too, which tell the AI nothing new.
const COMMAND = /^\s*<(?:command-name|local-command-(?:caveat|stdout|stderr))>/u;
function isMessage(row) {
  if (!row || !['user', 'assistant'].includes(row.type) || !row.uuid || row.isSidechain || row.isMeta) return false;
  const content = row.message?.content, text = Array.isArray(content) ? content.length === 1 && content[0]?.type === 'text' ? content[0].text : '' : content;
  return row.type === 'assistant' || typeof text !== 'string' || !COMMAND.test(text);
}

// Whether the conversation left the folder its Claude was started in (/cd, a
// worktree): `cwd` is where it is now. Claude started again in the same terminal
// would run in the first folder, and leaving a worktree without changes removes it.
function leftFolder(file, cwd) {
  let first = '', moved = '', worktree = '';
  eachLine(file, text => {
    if (!first && text.includes('"cwd"')) first = parse(text)?.cwd || '';
    if (!/"type":"(?:relocated|worktree-state)"/u.test(text)) return;
    const row = parse(text);
    if (row?.type === 'relocated') moved = row.relocatedCwd || '';
    if (row?.type === 'worktree-state') worktree = row.worktreeSession?.worktreePath || '';
  });
  return Boolean(cwd) && (worktree === cwd || moved === cwd && first !== cwd);
}

module.exports = { eachLine, findTranscript, isMessage, leftFolder, locateTranscript, runningTranscript, transcriptFile };
