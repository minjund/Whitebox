'use strict';
// The flags a running Claude Code was started with, read for starting it again
// on another account or as it was (src/claudeAccountSwitch.js). What is safe
// and unambiguous is carried; every other flag is named, never lost silently.
//
// Whitebox's launcher leaves the exact words of each start in a file of its own
// (bin/panel-provider.js). Without it only the process list is left, and macOS
// and Linux join the words there with spaces: a value with spaces in it cannot
// be told apart any more, so free text is then named and not carried.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { commandLineTokens } = require('./processMonitor');
const { LEFT_OUT, OWN_SETTINGS } = require('../bin/panel-provider');

const MAX_CARRIED = 6000;
const LAUNCH_FILE = pid => `${pid}.launch.json`;
// Takes no value, and holds for the conversation wherever it runs.
const PLAIN = new Set(['--verbose', '--ide', '--chrome', '--no-chrome', '--strict-mcp-config', '--disable-slash-commands']);
const FOLDERS = new Set(['--add-dir', '--plugin-dir']);
const FILES = new Set(['--mcp-config', '--append-system-prompt-file', '--system-prompt-file']);
// Lists of names: joining the words with spaces means the same.
const LISTS = new Set(['--allowedTools', '--allowed-tools', '--disallowedTools', '--disallowed-tools', '--tools']);
const WORDS = new Set(['--agent', '--setting-sources', '--fallback-model', '--autocompact']);
const TEXTS = new Set(['--append-system-prompt', '--system-prompt']);
// Which conversation it was, and its title, which the conversation keeps itself.
const OWN = new Set(['--resume', '-r', '--continue', '-c', '--session-id', '--fork-session', '--name', '-n']);
const BYPASS = new Set(['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions']);
const plainText = value => typeof value === 'string' && !/[\u0000-\u001f\u007f]/u.test(value);
// Words that are no path at all can be too long for one.
const stat = file => { try { return fs.statSync(file, { throwIfNoEntry: false }); } catch { return undefined; } };

// `words`: the arguments after "claude". `exact`: they are the real ones, not
// split at spaces. Returns { args, dropped, bypass, worktree, model, effort, permission, settings }:
// `args` go on the next command line as they are, `dropped` are flag names.
// `settings` is Whitebox's own choice of Fast and Ultracode for that start.
function readLaunch(words, { exact = false, cwd = '/', directory = '', platform = process.platform } = {}) {
  const result = { args: [], dropped: [], bypass: false, worktree: false, model: '', effort: '', permission: '', settings: null };
  const drop = name => { if (!result.dropped.includes(name)) result.dropped.push(name); };
  const flags = [];
  for (const word of words) {
    if (word === '--') break; // Only a first message follows.
    const flag = /^(--?[a-zA-Z][a-zA-Z0-9-]*)(?:=([\s\S]*))?$/u.exec(word);
    if (flag && (exact || word.startsWith('--') || /^-[a-z]$/u.test(word))) flags.push({ name: flag[1], values: flag[2] === undefined ? [] : [flag[2]] });
    else if (flags.length) flags.at(-1).values.push(word);
  }
  // Split at spaces, a path may be several words: the longest run that exists.
  const paths = (values, wanted) => {
    const found = [];
    for (let at = 0; at < values.length;) {
      let end = exact ? at + 1 : values.length;
      for (; end > at; end--) {
        const file = path.resolve(cwd, values.slice(at, end).join(' '));
        if (plainText(file) && wanted(stat(file))) { found.push(file); break; }
      }
      if (end === at) return null;
      at = end;
    }
    return found;
  };
  // PowerShell loses a double quote inside an argument.
  const fits = values => values.every(value => plainText(value) && !(platform === 'win32' && /"|\\$/u.test(value)));
  let uncertain = false;
  for (const { name, values } of flags) {
    const carry = found => { if (found && found.length && fits(found) && !found.includes(LEFT_OUT)) result.args.push(name, ...found); else drop(name); };
    // Free text may hold anything that looks like a flag.
    if (uncertain) { if (!OWN.has(name)) drop(name); continue; }
    if (['--worktree', '-w'].includes(name)) result.worktree = true;
    if (BYPASS.has(name)) result.bypass = true;
    else if (OWN.has(name)) { if (!exact && ['--name', '-n'].includes(name) && values.length > 1) uncertain = true; }
    else if (name === '--model') result.model = values[0] || '';
    else if (name === '--effort') result.effort = values[0] || '';
    else if (name === '--permission-mode') { if (values[0] === 'bypassPermissions') result.bypass = true; else result.permission = values[0] || ''; }
    else if (PLAIN.has(name)) result.args.push(name);
    else if (FOLDERS.has(name)) carry(paths(name === '--plugin-dir' && exact ? values.slice(0, 1) : values, found => found?.isDirectory() || name === '--plugin-dir' && found?.isFile()));
    else if (FILES.has(name)) carry(paths(values, found => found?.isFile()));
    else if (LISTS.has(name)) carry(values.length ? [values.join(' ')] : null);
    else if (WORDS.has(name)) carry(values.slice(0, 1));
    else if (TEXTS.has(name)) { if (exact) carry(values.slice(0, 1)); else { drop(name); uncertain = true; } }
    else if (name === '--settings') {
      const own = ownSettings(exact ? values[0] : values.join(' '), directory, platform);
      if (own) result.settings = own; else carry(paths(exact ? values.slice(0, 1) : values, found => found?.isFile()));
    } else { drop(name); if (!exact && values.length > 1) uncertain = true; }
  }
  if (result.args.join(' ').length > MAX_CARRIED) { result.args = []; for (const { name } of flags) if (!OWN.has(name)) drop(name); }
  return result;
}
// Whitebox's own settings for a start: words on macOS and Linux, a file on Windows.
function ownSettings(value = '', directory = '', platform = process.platform) {
  if (OWN_SETTINGS.includes(value)) return { fast: value.includes('fastMode'), ultracode: value.includes('ultracode') };
  const paths = platform === 'win32' ? path.win32 : path, name = paths.basename(value);
  if (directory && /^claude(?:-own-models)?(?:-fast)?(?:-ultracode)?\.settings\.json$/u.test(name) && paths.resolve(paths.dirname(value)) === paths.resolve(directory)) return { fast: name.includes('-fast'), ultracode: name.includes('-ultracode') };
  return null;
}

// The words of one running Claude: { words, exact }, or null when they cannot be read.
async function launchWords(child, snapshot, { directory, platform = process.platform, run = execFile } = {}) {
  const parents = [child.parentPid, ...(child.ancestorPids || [])].filter(Number.isSafeInteger);
  for (const pid of new Set(parents)) {
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(directory, LAUNCH_FILE(pid)), 'utf8'));
      // Of this very start: a process number is used again.
      if (Array.isArray(saved.args) && saved.args.every(item => typeof item === 'string') && Math.abs(Number(saved.at) - Date.parse(child.startedAt)) < 30_000) return { words: saved.args, exact: true };
    } catch { /* Not started by that process. */ }
  }
  if (platform === 'win32') {
    const line = await new Promise(resolve => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(child.pid)}').CommandLine`],
      { timeout: 8000, windowsHide: true, encoding: 'utf8' }, (error, stdout) => resolve(error ? '' : String(stdout).trim())));
    return line ? { words: afterClaude(commandLineTokens(line)), exact: true } : null;
  }
  // Whitebox's launcher adds arguments of its own to Claude's, so its line is read where there is one.
  const line = pid => String((snapshot?.activityRows || []).find(item => item.pid === pid)?.commandLine || '');
  const typed = /^\/[^\n]*?\/panel-provider\.js claude(?:\s+([\s\S]*))?$/u.exec(line(child.parentPid));
  const text = typed ? typed[1] || '' : line(child.pid);
  return typed || text ? { words: typed ? text.split(/\s+/u).filter(Boolean) : afterClaude(text.split(/\s+/u)), exact: false } : null;
}
// "node …/cli.js --x", "/…/claude --x": what follows the program itself.
function afterClaude(tokens) {
  const at = tokens.findIndex(token => /^--?[a-zA-Z]/u.test(token));
  return at < 0 ? [] : tokens.slice(at);
}

module.exports = { LAUNCH_FILE, launchWords, readLaunch };
