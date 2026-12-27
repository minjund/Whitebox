'use strict';
// What an AI of a new chat may do without asking, as choices of one id each. Only
// what the installed CLI names in its own --help is offered. No choice adds no
// flag: the person's own CLI settings decide then, as they always did.
const { execFile } = require('child_process');
const { atLeast } = require('./chatOptions');

// A CLI's first run after an update can be slow.
const HELP_TIMEOUT_MS = 10_000;
// The least first. `danger`: nothing is asked and nothing is held back.
const PERMISSIONS = {
  claude: [
    { id: 'plan', modes: ['plan'] },
    // Newer versions call the mode that asks "manual", older ones "default".
    { id: 'ask', modes: ['manual', 'default'] },
    { id: 'edits', modes: ['acceptEdits'] },
    { id: 'auto', modes: ['auto'] },
    { id: 'bypass', modes: ['bypassPermissions'], danger: true },
  ],
  codex: [
    // Codex has no flag for its Plan mode: src/chatStart.js turns it on in the
    // terminal. `since`: the first version that was seen to work this way.
    { id: 'plan', flags: [], since: [0, 179, 0] },
    { id: 'read-only', flags: ['--sandbox', 'read-only', '--ask-for-approval', 'on-request'] },
    { id: 'ask', flags: ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'] },
    { id: 'auto', flags: ['--approve-for-me'] },
    { id: 'bypass', flags: ['--dangerously-bypass-approvals-and-sandbox'], danger: true },
  ],
};

// What --help says of one option, up to the next option; '' when it has none.
function about(help, option) {
  const lines = String(help || '').split(/\r?\n/u), first = lines.findIndex(line => new RegExp(`^\\s*(?:-\\w,\\s*)?${option}(?![\\w-])`, 'u').test(line));
  if (first < 0) return '';
  const next = lines.findIndex((line, index) => index > first && /^\s*-{1,2}[a-zA-Z]/u.test(line));
  return lines.slice(first, next < 0 ? undefined : next).join('\n');
}
// [{ id, danger, flags }] of the choices this CLI has. `version`: what it says of
// itself; without it a choice that needs one is not there.
function permissionChoices(provider, help, version = '') {
  const has = (text, word) => new RegExp(`(?<![\\w-])${word}(?![\\w-])`, 'u').test(text);
  const modes = provider === 'claude' ? /choices:([\s\S]*?)\)/u.exec(about(help, '--permission-mode'))?.[1] || '' : '';
  return (PERMISSIONS[provider] || []).map(({ id, danger = false, modes: names, flags, since }) => {
    if (since && !atLeast(version, since)) return null;
    if (names) { const mode = names.find(name => has(modes, name)); return mode && { id, danger, flags: ['--permission-mode', mode] }; }
    const known = flags.every((word, index) => word.startsWith('--') ? about(help, word) : has(about(help, flags[index - 1]), word));
    return known && { id, danger, flags };
  }).filter(Boolean);
}
// The CLI's own --help, or --version, '' when it could not be read. npm installs a
// .cmd on Windows, which only cmd.exe runs.
function cliHelp(file, env = process.env, platform = process.platform, option = '--help') {
  return new Promise(resolve => {
    const script = platform === 'win32' && /\.(?:cmd|bat)$/iu.test(file);
    if (!file || script && /["%!^&|<>\r\n]/u.test(file)) { resolve(''); return; }
    const [command, args] = script ? [env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}" ${option}"`]] : [file, [option]];
    try { execFile(command, args, { env, timeout: HELP_TIMEOUT_MS, windowsHide: true, windowsVerbatimArguments: script, maxBuffer: 1024 * 1024 }, (error, stdout) => resolve(error ? '' : String(stdout))); }
    catch { resolve(''); }
  });
}

module.exports = { PERMISSIONS, cliHelp, permissionChoices };
