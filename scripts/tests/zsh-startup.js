'use strict';
// A Whitebox zsh terminal reads the user's own startup files once each, then
// puts Whitebox's claude/codex launchers first on PATH even when those files
// put ~/.local/bin first, and gives the shell back the user's ZDOTDIR and
// history file.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zshStartupDirectory, ensureZshStartup, zshStartupEnvironment } = require('../../src/zshStartup');

if (process.platform === 'win32' || !fs.existsSync('/bin/zsh')) { console.log('SKIP zsh startup: no /bin/zsh'); process.exit(0); }

const homes = [];
process.on('exit', () => { for (const home of homes) try { fs.rmSync(home, { recursive: true, force: true }); } catch {} });
function fakeHome() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-zsh-')));
  homes.push(home);
  const bin = path.join(home, '.whitebox', 'bin'), local = path.join(home, '.local', 'bin');
  for (const dir of [bin, local]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho whitebox\n', { mode: 0o755 });
  fs.writeFileSync(path.join(local, 'claude'), '#!/bin/sh\necho real\n', { mode: 0o755 });
  return { home, bin, local };
}
function userFiles(dir, log) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) fs.appendFileSync(path.join(dir, name), `print -r -- ${name} >> ${log}\n`);
  fs.appendFileSync(path.join(dir, '.zprofile'), 'export PATH="$HOME/.local/bin:$PATH"\n');
  fs.appendFileSync(path.join(dir, '.zshrc'), 'path=("$HOME/.local/bin" $path)\n');
}
function run({ home, bin }, { args = ['-l', '-i'], env = {} } = {}) {
  const directory = zshStartupDirectory(home);
  assert.equal(ensureZshStartup(directory), true, 'the startup files are written');
  const base = { HOME: home, USER: os.userInfo().username, PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, TERM: 'xterm-256color', ...env };
  const full = { ...base, ...zshStartupEnvironment(base, { directory, binDirectory: bin }) };
  const probe = 'print -r -- "WHICH=$(command -v claude)"; print -r -- "Z=${+ZDOTDIR}:${ZDOTDIR-}"; print -r -- "H=$HISTFILE"; print -r -- "LEFT=${WHITEBOX_USER_ZDOTDIR-}${WHITEBOX_BIN-}${WHITEBOX_ZDOTDIR-}"';
  const result = spawnSync('/bin/zsh', [...args, '-c', probe], { env: full, encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, `zsh exited cleanly: ${result.stderr}`);
  const value = key => (new RegExp(`^${key}=(.*)$`, 'mu').exec(result.stdout) || [])[1];
  return { which: value('WHICH'), zdotdir: value('Z'), histfile: value('H'), left: value('LEFT') };
}

// 1. The user's profile puts ~/.local/bin first: `claude` is still Whitebox's launcher.
{
  const box = fakeHome(), log = path.join(box.home, 'order.log');
  userFiles(box.home, log);
  const out = run(box);
  assert.equal(out.which, path.join(box.bin, 'claude'), 'claude resolves to the Whitebox launcher after the user files reorder PATH');
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['.zshenv', '.zprofile', '.zshrc', '.zlogin'], 'each user file is read once, in zsh order');
  assert.equal(out.zdotdir, '0:', 'ZDOTDIR is unset again when the user had none');
  assert.equal(out.left, '', 'no Whitebox helper variables are left');
  if (fs.existsSync('/etc/zshrc') && /HISTFILE=/u.test(fs.readFileSync('/etc/zshrc', 'utf8'))) assert.equal(out.histfile, path.join(box.home, '.zsh_history'), 'history stays in the user\'s file');
  // Written again unchanged: the files are stable.
  const before = fs.readFileSync(path.join(zshStartupDirectory(box.home), '.zlogin'), 'utf8');
  run(box);
  assert.equal(fs.readFileSync(path.join(zshStartupDirectory(box.home), '.zlogin'), 'utf8'), before);
}
// 2. A ZDOTDIR the user set before Whitebox: read from there, given back.
{
  const box = fakeHome(), log = path.join(box.home, 'order.log'), own = path.join(box.home, '.config', 'zsh');
  userFiles(own, log);
  const out = run(box, { env: { ZDOTDIR: own } });
  assert.equal(out.which, path.join(box.bin, 'claude'));
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['.zshenv', '.zprofile', '.zshrc', '.zlogin'], 'the files in the user\'s ZDOTDIR are read');
  assert.equal(out.zdotdir, `1:${own}`, 'the user\'s ZDOTDIR is given back');
}
// 3. A ZDOTDIR the user's .zshenv sets: the rest is read from there.
{
  const box = fakeHome(), log = path.join(box.home, 'order.log'), moved = path.join(box.home, 'zd');
  fs.writeFileSync(path.join(box.home, '.zshenv'), `print -r -- .zshenv >> ${log}\nZDOTDIR=${moved}\n`);
  userFiles(moved, log);
  fs.writeFileSync(path.join(moved, '.zshenv'), '');
  const out = run(box);
  assert.equal(out.which, path.join(box.bin, 'claude'));
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['.zshenv', '.zprofile', '.zshrc', '.zlogin'], 'the files in the ZDOTDIR set by .zshenv are read');
  assert.equal(out.zdotdir, `1:${moved}`);
}
// 4. Not a login shell: .zshrc finishes the startup.
{
  const box = fakeHome(), log = path.join(box.home, 'order.log');
  userFiles(box.home, log);
  const out = run(box, { args: ['-i'] });
  assert.equal(out.which, path.join(box.bin, 'claude'));
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['.zshenv', '.zshrc']);
  assert.equal(out.zdotdir, '0:');
}
// 5. No user files at all.
{
  const box = fakeHome();
  const out = run(box);
  assert.equal(out.which, path.join(box.bin, 'claude'));
  assert.equal(out.zdotdir, '0:');
}
console.log('PASS zsh startup: user files read once each (own or moved ZDOTDIR), Whitebox launchers first on PATH afterwards, ZDOTDIR and history file given back, login and non-login');
