'use strict';

const crypto = require('crypto');
const { accountCommand } = require('./claudeAccounts');

// Claude Code's own sign-in for one profile folder (src/claudeAccounts.js says
// how the folder is given). Get-Command finds the program itself, not an alias
// or a function called claude.
function claudeLoginCommand(profile, platform = process.platform) {
  try {
    return accountCommand(profile, platform === 'win32' ? '& (Get-Command claude -CommandType Application -ErrorAction Stop | Select-Object -First 1) auth login' : 'claude auth login', platform);
  } catch { throw new Error('이 프로필의 폴더 이름으로는 로그인 터미널을 열 수 없어요.'); }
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
