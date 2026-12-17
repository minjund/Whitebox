'use strict';
// zsh startup for Whitebox shell terminals.
//
// Whitebox puts its claude/codex launchers (~/.whitebox/bin) first on PATH
// when it starts a terminal, but a login zsh then reads the user's own startup
// files, and those often put ~/.local/bin or Homebrew first again. `claude`
// typed by hand then ran the real CLI directly: no Whitebox panel tools and no
// guard hook, so the reply-language guidance never reached it.
//
// The terminal starts with ZDOTDIR pointing at these files. Each reads the
// user's own file of the same name with the user's ZDOTDIR in place (a ZDOTDIR
// the user's .zshenv sets is followed), then the last one puts the launchers
// first again and gives the shell back the user's ZDOTDIR.
const fs = require('fs');
const path = require('path');

const MARK = '# Whitebox zsh startup (generated; rewritten when Whitebox starts a terminal)';

// Read the user's file `name` with their ZDOTDIR in place.
const readOwn = name => [
  'WHITEBOX_ZDOTDIR=$ZDOTDIR',
  'ZDOTDIR=${WHITEBOX_USER_ZDOTDIR:-$HOME}',
  `[[ -r $ZDOTDIR/${name} ]] && builtin source $ZDOTDIR/${name}`,
  'WHITEBOX_USER_ZDOTDIR=$ZDOTDIR',
  'ZDOTDIR=$WHITEBOX_ZDOTDIR',
].join('\n');

// After the user's last startup file: the launchers first, the user's ZDOTDIR back.
const FINISH = [
  '() {',
  '  emulate -L zsh',
  '  if [[ -n $WHITEBOX_BIN ]]; then path=("$WHITEBOX_BIN" ${path:#${(b)WHITEBOX_BIN}}); fi',
  '}',
  'if [[ -n $WHITEBOX_USER_ZDOTDIR_SET || ${WHITEBOX_USER_ZDOTDIR:-$HOME} != $HOME ]]; then ZDOTDIR=${WHITEBOX_USER_ZDOTDIR:-$HOME}; else unset ZDOTDIR; fi',
  'unset WHITEBOX_ZDOTDIR WHITEBOX_USER_ZDOTDIR WHITEBOX_USER_ZDOTDIR_SET WHITEBOX_BIN',
].join('\n');

const FILES = Object.freeze({
  '.zshenv': [MARK, readOwn('.zshenv')].join('\n'),
  '.zprofile': [MARK, readOwn('.zprofile')].join('\n'),
  // The system zshrc names the history file after ZDOTDIR: keep the user's.
  '.zshrc': [MARK,
    '[[ $HISTFILE == $ZDOTDIR/.zsh_history ]] && HISTFILE=${WHITEBOX_USER_ZDOTDIR:-$HOME}/.zsh_history',
    readOwn('.zshrc'),
    // A shell that is not a login shell reads no .zlogin.
    `if [[ ! -o login ]]; then\n${FINISH}\nfi`].join('\n'),
  '.zlogin': [MARK, readOwn('.zlogin'), FINISH].join('\n'),
});

function zshStartupDirectory(home) { return path.join(home, '.whitebox', 'shell', 'zsh'); }

// Writes the files when missing or different. Returns false when it cannot.
function ensureZshStartup(directory, fileSystem = fs) {
  try {
    fileSystem.mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const [name, text] of Object.entries(FILES)) {
      const file = path.join(directory, name), body = `${text}\n`;
      let current = null;
      try { current = fileSystem.readFileSync(file, 'utf8'); } catch {}
      if (current !== body) fileSystem.writeFileSync(file, body, { mode: 0o600 });
    }
    return true;
  } catch { return false; }
}

// The environment changes for a zsh terminal: ZDOTDIR to these files, with the
// user's own ZDOTDIR and the launcher directory carried along.
function zshStartupEnvironment(env, { directory, binDirectory }) {
  const own = typeof env.ZDOTDIR === 'string' && env.ZDOTDIR.trim() ? env.ZDOTDIR : '';
  if (own && path.resolve(own) === path.resolve(directory)) return {};
  return {
    ZDOTDIR: directory,
    WHITEBOX_USER_ZDOTDIR: own || env.HOME || '',
    ...(own ? { WHITEBOX_USER_ZDOTDIR_SET: '1' } : {}),
    WHITEBOX_BIN: binDirectory,
  };
}

function isZsh(file) { return path.basename(String(file || '')) === 'zsh'; }

module.exports = { FILES, zshStartupDirectory, ensureZshStartup, zshStartupEnvironment, isZsh };
