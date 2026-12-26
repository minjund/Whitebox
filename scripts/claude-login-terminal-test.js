'use strict';

// Signing a Claude profile in again opens a real shell terminal that runs a fake
// `claude`. Everything is in a temporary home: no real profile, login or browser.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { existsSync, readFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ClaudeProfileUsage, readClaudeLogin } = require('../src/claudeProfileUsage');
const { claudeProfileId } = require('../src/claudeHomes');
const { claudeLoginCommand, openClaudeLoginTerminal } = require('../src/claudeLogin');
const { createWorkspaceTerminal } = require('../bin/panel-provider');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = async function claudeLoginTerminalTest() {
  // PowerShell: the text only (there is no PowerShell on the Macs this runs on).
  assert.match(claudeLoginCommand({ dir: "C:\\Users\\O'Neil A\\.claude-pb1", isDefault: false }, 'win32'), /CLAUDE_CONFIG_DIR = 'C:\\Users\\O''Neil A\\\.claude-pb1';.*\) auth login \} finally \{/u);
  assert.match(claudeLoginCommand({ dir: 'C:\\Users\\a\\.claude', isDefault: true }, 'win32'), /CLAUDE_CONFIG_DIR = \$null;/u);
  assert.throws(() => claudeLoginCommand({ dir: '/a\nrm -rf b', isDefault: false }, 'linux'), /열 수 없어요/u);
  if (process.platform === 'win32') return;

  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'whitebox-claude-login-')));
  const home = path.join(root, "ho'me $HOME `x` \\n"), bin = path.join(root, 'bin'), record = path.join(root, 'record');
  const saved = Object.fromEntries(['HOME', 'PATH', 'SHELL', 'ZDOTDIR', 'CLAUDE_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR'].map(key => [key, process.env[key]]));
  let manager;
  try {
    await fs.mkdir(home); await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'claude'), `#!/bin/sh\nprintf '%s|%s|%s\\n' "$*" "\${CLAUDE_CONFIG_DIR-unset}" "\${CLAUDE_SECURESTORAGE_CONFIG_DIR-unset}" >> '${record}'\necho FAKE-LOGIN-RAN\n`, { mode: 0o755 });
    // A user's own alias and function called claude must not be what runs.
    const startup = `export PATH='${bin}':"$PATH"\nalias claude='echo ALIAS'\n`;
    for (const name of ['.zshrc', '.bash_profile']) await fs.writeFile(path.join(home, name), startup);
    const inherited = path.join(home, '.claude-other');
    Object.assign(process.env, { HOME: home, PATH: `${bin}:${saved.PATH}`, CLAUDE_CONFIG_DIR: inherited, CLAUDE_SECURESTORAGE_CONFIG_DIR: inherited });
    delete process.env.ZDOTDIR;

    // Each shell gives the exact folder to the command, and to that command only.
    const odd = path.join(home, '.claude-a b\'c"d\\e');
    for (const shell of ['/bin/zsh', '/bin/bash', '/bin/dash', '/opt/homebrew/bin/fish', '/usr/bin/fish'].filter(existsSync)) {
      await fs.rm(record, { force: true });
      const run = spawnSync(shell, ['-c', `${claudeLoginCommand({ dir: odd, isDefault: false })}; env`], { encoding: 'utf8' });
      assert.equal(readFileSync(record, 'utf8'), `auth login|${odd}|unset\n`, shell);
      assert(run.stdout.includes(`CLAUDE_CONFIG_DIR=${inherited}\n`), `${shell}: later commands keep their own value`);
    }

    const signIn = async (dir, extra) => {
      await fs.mkdir(path.join(dir, 'projects'), { recursive: true });
      await fs.writeFile(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'fake', refreshToken: 'fake', accountUuid: 'person', expiresAt: 1, refreshTokenExpiresAt: 1, ...extra } }));
    };
    const standard = path.join(home, '.claude'), work = path.join(home, '.claude-work'), valid = path.join(home, '.claude-valid'), idle = path.join(home, '.claude-idle');
    await signIn(standard); await signIn(work); await signIn(odd);
    await signIn(valid, { expiresAt: Date.now() + 9e6 }); await signIn(idle, { refreshTokenExpiresAt: Date.now() + 9e6 });
    let requests = 0;
    // The odd folder can only come from CLAUDE_CONFIG_DIR; the others are found by name.
    const usage = new ClaudeProfileUsage({ home, env: { CLAUDE_CONFIG_DIR: odd }, readLogin: args => readClaudeLogin({ ...args, platform: 'linux' }),
      fetchImpl: async () => { requests += 1; return { ok: true, status: 200, json: async () => ({ five_hour: { utilization: 5 } }) }; } });

    const { TerminalManager } = require('../src/terminalManager');
    process.env.SHELL = existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
    manager = new TerminalManager({ storeFile: path.join(root, 'store', 'terminals.json') });
    let creations = 0;
    const open = payload => openClaudeLoginTerminal(payload, { usage, manager, createTerminal: options => { creations += 1; return createWorkspaceTerminal(manager, options, path.join(home, '.whitebox', 'bin')); } });
    const ask = (dir, creationId, extra = {}) => ({ profileId: claudeProfileId(dir), cwd: root, cols: 100, rows: 30, creationId, ...extra });
    const ran = async count => {
      let lines = [];
      for (let wait = 0; wait < 150 && lines.length < count; wait += 1) { await pause(100); lines = existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n') : []; }
      return lines;
    };

    // Refused before any terminal is made.
    await assert.rejects(open(ask(path.join(home, '.claude-none'), 'workspace:x')), /찾지 못했어요/u);
    await assert.rejects(open({ ...ask(work, 'workspace:x'), profileId: work }), /찾지 못했어요/u, 'a path is not an id');
    for (const dir of [valid, idle]) await assert.rejects(open(ask(dir, 'workspace:x')), /다시 로그인하지 않아도/u);
    await assert.rejects(open(ask(work, '')), /올바르지 않아요/u);
    assert.equal(creations, 0); assert.equal(manager.list().length, 0);

    // A profile, with two clicks at once and one later: one terminal, one login.
    await fs.rm(record, { force: true });
    const [first, second] = await Promise.all([open(ask(work, 'workspace:one', { command: 'touch x', dir: '/tmp' })), open(ask(work, 'workspace:one'))]);
    assert.equal(second.id, first.id); assert.equal(first.creationId, 'workspace:one'); assert.equal(first.status, 'running');
    assert.deepEqual(await ran(1), [`auth login|${work}|unset`]);
    assert.equal((await open(ask(work, 'workspace:one'))).id, first.id);
    await assert.rejects(open(ask(standard, 'workspace:one')), undefined, 'one id never serves two profiles');
    // The default profile, although a folder is inherited; then the odd folder.
    await open(ask(standard, 'workspace:two')); assert.equal((await ran(2))[1], 'auth login|unset|unset');
    await open(ask(odd, 'workspace:three')); assert.deepEqual((await ran(3)).slice(2), [`auth login|${odd}|unset`]);
    await pause(500);
    assert.equal((await ran(3)).length, 3, 'no login ran twice');
    assert.equal(manager.list().length, 3);
    const shell = manager.get(first.id);
    assert.equal(shell.status, 'running', 'the shell stays open');
    assert(shell.replay.includes('FAKE-LOGIN-RAN') && !shell.replay.includes('ALIAS'));

    // The end of the sign-in shows on the next call, not after the usual wait.
    const reason = async dir => (await usage.collect()).profiles.find(item => item.id === claudeProfileId(dir)).reason;
    assert.equal(await reason(work), 'login-required');
    const before = requests;
    await signIn(work, { accessToken: 'fake-new', expiresAt: Date.now() + 9e6, refreshTokenExpiresAt: Date.now() + 9e7 });
    assert.equal(await reason(work), ''); await usage.collect();
    assert.equal(requests, before + 1, 'and the endpoint is asked once');
    console.log('PASS Claude login terminal: profile folder, quoting, default profile, refusals, one login per request and early re-check');
  } finally {
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    if (manager) { for (const session of manager.list()) await Promise.resolve(manager.kill(session.id)).catch(() => {}); manager.dispose(); }
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};

if (require.main === module) module.exports().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
