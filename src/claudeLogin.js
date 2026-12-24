'use strict';

const crypto = require('crypto');
const { claudeConfigDir } = require('./claudeProfileUsage');

// Single quotes for zsh, bash, sh and fish. A quote and a backslash go in
// double quotes: fish also reads backslashes inside single quotes.
const posixQuote = value => `'${value.replace(/['\\]/gu, char => char === "'" ? `'"'"'` : `'"\\\\"'`)}'`;
// PowerShell ends a single-quoted string at typographic quotes too.
const powershellQuote = value => `'${value.replace(/['\u2018\u2019\u201a\u201b]/gu, '$&$&')}'`;

// Claude Code's own sign-in for one profile folder. The variables hold for this
// command only. The default profile is what `claude` uses with no folder set,
// so an inherited one is taken away there. `env` and Get-Command find the
// program itself, not an alias or a function called claude.
function claudeLoginCommand({ dir, isDefault }, platform = process.platform) {
  const folder = isDefault ? '' : claudeConfigDir(dir, platform);
  if (/[\u0000-\u001f\u007f]/u.test(folder)) throw new Error('이 프로필의 폴더 이름으로는 로그인 터미널을 열 수 없어요.');
  if (platform === 'win32') {
    return `& { $before = $env:CLAUDE_CONFIG_DIR, $env:CLAUDE_SECURESTORAGE_CONFIG_DIR; try { $env:CLAUDE_CONFIG_DIR = ${folder ? powershellQuote(folder) : '$null'}; $env:CLAUDE_SECURESTORAGE_CONFIG_DIR = $null; & (Get-Command claude -CommandType Application -ErrorAction Stop | Select-Object -First 1) auth login } finally { $env:CLAUDE_CONFIG_DIR, $env:CLAUDE_SECURESTORAGE_CONFIG_DIR = $before } }`;
  }
  // The leading space keeps it out of the shell's history, like Whitebox's own first line.
  return ` env -u CLAUDE_SECURESTORAGE_CONFIG_DIR ${folder ? `CLAUDE_CONFIG_DIR=${posixQuote(folder)}` : '-u CLAUDE_CONFIG_DIR'} claude auth login`;
}

// Opens an ordinary shell terminal and types the sign-in command into it. The
// renderer names a profile by id only; the folder and the command are made here.
async function openClaudeLoginTerminal(payload, { usage, manager, createTerminal, platform = process.platform }) {
  const { profileId, cwd, cols, rows, creationId } = payload || {};
  if (typeof creationId !== 'string' || !/^workspace:[\w:-]{1,150}$/u.test(creationId)) throw new Error('로그인 터미널을 여는 요청이 올바르지 않아요.');
  if (!manager) throw new Error('터미널이 아직 준비되지 않았어요. 잠시 뒤 다시 눌러 주세요.');
  const profile = await usage.loginProfile(profileId);
  const command = claudeLoginCommand(profile, platform);
  const session = await createTerminal({ type: platform === 'win32' ? 'powershell' : 'shell', cwd, cols, rows, creationId });
  if (session.creationUnavailable) return session;
  // One delivery per creation id: a second click finds the command already sent.
  const deliveryId = `claude-login:${crypto.createHash('sha256').update(creationId).digest('hex')}`;
  const sent = await manager.command(session.id, command, { deliveryId });
  if (sent?.ok === false || (sent?.deliveryState === 'unknown' && !sent.duplicate)) throw new Error('로그인 명령을 보냈는지 확인하지 못했어요. 열린 터미널을 확인해 주세요.');
  usage.expectLogin(profile.id);
  return session;
}

module.exports = { claudeLoginCommand, openClaudeLoginTerminal };
