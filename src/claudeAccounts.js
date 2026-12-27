'use strict';
// Running Claude Code on one of this computer's Claude accounts. An account is
// a config folder (src/claudeHomes.js). A window names one by its id only: the
// folder and every command or environment made with it come from here. No login
// or token is read or kept.
const path = require('path');
const { claudeConfigDir } = require('./claudeProfileUsage');

const ACCOUNT_ID = /^[a-f0-9]{12}$/u;
// Single quotes for zsh, bash, sh and fish. A quote and a backslash go in
// double quotes: fish also reads backslashes inside single quotes.
const posixQuote = value => `'${value.replace(/['\\]/gu, char => char === "'" ? `'"'"'` : `'"\\\\"'`)}'`;
// PowerShell ends a single-quoted string at typographic quotes too.
const powershellQuote = value => `'${value.replace(/['\u2018\u2019\u201a\u201b]/gu, '$&$&')}'`;

// What CLAUDE_CONFIG_DIR is for an account: '' for the default one, which is
// what `claude` uses with no folder set (its login is stored under another name
// when the same folder is set, see keychainServices).
function accountFolder({ dir, isDefault }, platform = process.platform) {
  const folder = isDefault ? '' : claudeConfigDir(dir, platform);
  if (/[\u0000-\u001f\u007f]/u.test(folder)) throw new Error('이 프로필의 폴더 이름으로는 Claude를 실행할 수 없어요.');
  return folder;
}

// `command` on that account. The variables hold for this command only: the
// shell's own ones are as before once it ends, so a `claude` typed later by hand
// does not run on this account. On macOS and Linux `env` finds the program
// itself, not an alias or a function called claude.
function accountCommand(account, command, platform = process.platform) {
  const folder = accountFolder(account, platform);
  if (platform === 'win32') {
    return `& { $before = $env:CLAUDE_CONFIG_DIR, $env:CLAUDE_SECURESTORAGE_CONFIG_DIR; try { $env:CLAUDE_CONFIG_DIR = ${folder ? powershellQuote(folder) : '$null'}; $env:CLAUDE_SECURESTORAGE_CONFIG_DIR = $null; ${command} } finally { $env:CLAUDE_CONFIG_DIR, $env:CLAUDE_SECURESTORAGE_CONFIG_DIR = $before } }`;
  }
  // The leading space keeps it out of the shell's history, like Whitebox's own first line.
  return ` env -u CLAUDE_SECURESTORAGE_CONFIG_DIR ${folder ? `CLAUDE_CONFIG_DIR=${posixQuote(folder)}` : '-u CLAUDE_CONFIG_DIR'} ${command}`;
}

// The same for a Claude that Whitebox itself runs.
function accountEnv(account, env = process.env, platform = process.platform) {
  const { CLAUDE_CONFIG_DIR, CLAUDE_SECURESTORAGE_CONFIG_DIR, ...rest } = env, folder = accountFolder(account, platform);
  // A wrapper finds what it needs, `claude` too, where the shell found the wrapper.
  const PATH = account.wrapper?.PATH ? { PATH: [env.PATH, account.wrapper.PATH].filter(Boolean).join(path.delimiter) } : {};
  return folder ? { ...rest, ...PATH, CLAUDE_CONFIG_DIR: folder } : rest;
}
// The program that is Claude on an account: the word typed into a shell, and the
// file Whitebox runs itself instead of `file` ('' when it cannot: on Windows only
// an .exe is run without a shell).
const claudeWord = account => account?.wrapper?.name || 'claude';
function claudeFile(account, file, platform = process.platform) {
  const own = account?.wrapper ? account.wrapper.file : file;
  return platform === 'win32' && !/\.exe$/iu.test(own) ? '' : own;
}

class ClaudeAccounts {
  // `usage`: the ClaudeProfileUsage that Settings › 연결 shows.
  constructor({ usage }) { this.usage = usage; }
  // { id, dir, isDefault, name, signedIn, wrapper? }, or null for an account that is not
  // on this computer (any more).
  async get(id) {
    if (typeof id !== 'string' || !ACCOUNT_ID.test(id)) return null;
    return this.usage().account(id);
  }
}

module.exports = { ACCOUNT_ID, ClaudeAccounts, accountCommand, accountEnv, accountFolder, claudeFile, claudeWord, posixQuote, powershellQuote };
