'use strict';
// Terminal guard hook (item: terminal operations stay inside Whitebox) and the
// default terminal folder that Claude can remember as trusted.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const guard = require('../bin/terminal-guard-hook');
const provider = require('../bin/panel-provider');
const installer = require('../src/terminalGuardHookInstaller');
const { defaultTerminalCwd, DEFAULT_FOLDER_NAME } = require('../src/terminalDefaultCwd');

const denied = [
  'tmux new-session -d -s x', 'tmux', 'tmux split-window -h', 'TERM=x tmux send-keys -t 1 ls Enter', '/opt/homebrew/bin/tmux capture-pane -p',
  'cmux new-split right', 'open -a Terminal .', 'open -na iTerm', `osascript -e 'tell application "Terminal" to do script "ls"'`,
  'wezterm cli split-pane', 'kitty @ launch', 'bash -lc "tmux new -d"', 'cd x && tmux attach', 'sudo tmux kill-server', 'zellij run -- ls',
  'screen -dmS w', 'gnome-terminal -- bash', 'start wt.exe', 'echo $(tmux new -d)', 'nohup -n tmux new',
];
const allowed = [
  'ls -la', 'grep -rn tmux src', 'tmux -V', 'git commit -m "open the panel"', 'open README.md', 'open https://example.com', 'npm test',
  'screen -ls', 'zellij ls', 'whitebox new-terminal codex --count 3', 'whitebox send --surface abc hello', 'echo terminal',
  'node scripts/x.js 2>&1 | tail', 'cat tmux.conf', `osascript -e 'display notification "hi"'`, 'kitty --version', 'rg "split-window" .', 'start-server.sh',
];
for (const command of denied) assert.ok(guard.blockedCommand(command), `should deny: ${command}`);
for (const command of allowed) assert.equal(guard.blockedCommand(command), '', `should allow: ${command}`);
assert.ok(guard.blockedCommand(['bash', '-lc', 'tmux new -d']), 'argv form is inspected');

// Only Whitebox PTYs (WHITEBOX_SURFACE_ID) are affected.
const pre = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'tmux new -d' } };
assert.equal(guard.respond(pre, {}), null);
assert.equal(guard.respond(pre, { WHITEBOX_SURFACE_ID: 's' }).hookSpecificOutput.permissionDecision, 'deny');
assert.match(guard.respond(pre, { WHITEBOX_SURFACE_ID: 's' }).hookSpecificOutput.permissionDecisionReason, /whitebox new-terminal/u);
assert.equal(guard.respond({ ...pre, tool_input: { command: 'ls' } }, { WHITEBOX_SURFACE_ID: 's' }), null);
assert.equal(guard.respond({ hook_event_name: 'SessionStart' }, { WHITEBOX_SURFACE_ID: 's' }).hookSpecificOutput.additionalContext, `${guard.GUIDANCE}\n${guard.LANGUAGE_RULE}`);
const prompted = prompt => guard.respond({ hook_event_name: 'UserPromptSubmit', prompt }, { WHITEBOX_SURFACE_ID: 's' }).hookSpecificOutput.additionalContext;
assert.equal(prompted('터미널 3개 열어서 나눠 줘'), `${guard.GUIDANCE}\n${guard.LANGUAGE_GUIDANCE.ko}`);
// Every prompt carries the reply language; terminal guidance only when terminals come up.
assert.equal(prompted('이 함수 리팩터링해 줘'), guard.LANGUAGE_GUIDANCE.ko);
assert.equal(prompted('refactor this function'), guard.LANGUAGE_RULE);
assert.equal(prompted('この関数を直して'), guard.LANGUAGE_GUIDANCE.ja);
assert.equal(prompted('帮我修复这个函数'), guard.LANGUAGE_GUIDANCE.zh);
// Korean words around English paste, code, URLs and paths are still Korean.
assert.equal(guard.promptLanguage('이거 왜 실패해? <pasted_content id="a">Error: ENOENT no such file or directory</pasted_content>'), 'ko');
assert.equal(guard.promptLanguage('`npm test` 돌려봐 https://github.com/x/y/pull/1 /Users/a/b.js'), 'ko');
// Pasted Korean under English words is not the user's language.
assert.equal(guard.promptLanguage('summarize this <pasted_content id="b">회의록 내용입니다</pasted_content>'), '');
assert.equal(guard.promptLanguage('fix `한글` in /tmp/한국어.txt'), '');
assert.equal(guard.promptLanguage('/clear'), '');
assert.equal(guard.respond({ hook_event_name: 'SessionStart' }, {}), null);

// The script reads hook JSON on stdin and writes the decision on stdout.
const script = path.join(__dirname, '..', 'bin', 'terminal-guard-hook.js');
const run = (input, env) => execFileSync(process.execPath, [script], { input: JSON.stringify(input), env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
assert.equal(JSON.parse(run(pre, { WHITEBOX_SURFACE_ID: 's' })).hookSpecificOutput.permissionDecision, 'deny');
assert.equal(run(pre, {}), '');
assert.equal(execFileSync(process.execPath, [script], { input: 'not json', encoding: 'utf8' }), '');

// Claude gets session-scoped hooks through --settings; user flags and utilities are untouched.
const server = { command: '/x/node', args: ['/x/panel-mcp.js'], env: { WHITEBOX_SURFACE_ID: 's' } };
const command = provider.guardHookCommand('/x/node');
const claudeArgs = provider.providerArgs('claude', ['--model', 'opus'], server, command);
const settings = JSON.parse(claudeArgs[claudeArgs.indexOf('--settings') + 1]);
assert.equal(settings.hooks.PreToolUse[0].matcher, 'Bash');
assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /terminal-guard-hook\.js' --whitebox-terminal-guard$/u);
assert.ok(settings.hooks.SessionStart && settings.hooks.UserPromptSubmit);
assert.ok(!JSON.parse(claudeArgs[claudeArgs.indexOf('--mcp-config') + 1]).mcpServers.whitebox_panel.guard);
const own = provider.providerArgs('claude', ['--settings', '/mine.json'], server, command);
assert.equal(own.filter(arg => arg === '--settings').length, 1);
assert.deepEqual(provider.providerArgs('claude', ['-p', 'hi'], server, command), ['-p', 'hi']);
const separated = provider.providerArgs('claude', ['--', 'prompt'], server, command);
assert.ok(separated.indexOf('--settings') < separated.indexOf('--'));
assert.ok(!provider.providerArgs('codex', [], server, command).some(arg => arg.includes('hooks')));

// Windows has no provider adapter: a new chat's settings file brings the hooks (src/chatStart.js).
const windows = provider.windowsGuardSettings("C:\\Users\\O'Brien 두해\\Whitebox.exe", 'C:\\app\\bin\\terminal-guard-hook.cmd').hooks;
assert.deepEqual([windows.PreToolUse[0].matcher, windows.PreToolUse[0].hooks[0].command], ['Bash|PowerShell',
  `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "& 'C:/app/bin/terminal-guard-hook.cmd' 'C:/Users/O''Brien 두해/Whitebox.exe'; exit 0"`]);
assert.ok(windows.SessionStart && windows.UserPromptSubmit);
for (const odd of ['C:\\a$b\\x.exe', 'C:\\a`b\\x.exe']) assert.deepEqual(provider.windowsGuardSettings(odd), {}, 'a path a shell would change is not used');
assert.match(fs.readFileSync(path.join(__dirname, '..', 'bin', 'terminal-guard-hook.cmd'), 'latin1'), /^@echo off\r\n[\s\S]*"%~1" "%~dp0terminal-guard-hook\.js"[^\r\n]*\r\nexit \/b 0\r\n$/u);
// On Windows the line itself is run, by both shells Claude may use, with the real Electron.
if (process.platform === 'win32') {
  const { spawnSync } = require('child_process');
  const line = provider.windowsGuardSettings(require('electron')).hooks.UserPromptSubmit[0].hooks[0].command;
  const bash = [process.env.CLAUDE_CODE_GIT_BASH_PATH, 'C:\\Program Files\\Git\\bin\\bash.exe'].find(file => file && fs.existsSync(file));
  assert.ok(bash, 'Git Bash is on this computer');
  for (const [shell, args] of [[bash, ['-c', line]], ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', line]]]) {
    const ask = input => {
      const result = spawnSync(shell, args, { input: JSON.stringify(input), env: { ...process.env, WHITEBOX_SURFACE_ID: 's' }, encoding: 'utf8', timeout: 60000 });
      assert.equal(result.status, 0, `${shell}: ${result.error || ''} ${result.stderr}`);
      return JSON.parse(result.stdout).hookSpecificOutput;
    };
    const started = Date.now();
    assert.equal(ask(pre).permissionDecision, 'deny', shell);
    assert.equal(ask({ hook_event_name: 'UserPromptSubmit', prompt: '이 함수 고쳐 줘' }).additionalContext, guard.LANGUAGE_GUIDANCE.ko, `${shell}: Korean in and out`);
    console.log(`Windows guard hook through ${path.basename(shell)}: ok, ${Math.round((Date.now() - started) / 2)} ms a run`);
  }
}

// Codex: reviewed hooks in hooks.json + trusted hashes in config.toml.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-guard-'));
try {
  const codexHome = path.join(temp, '.codex');
  fs.mkdirSync(codexHome);
  const existing = { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: '/other/hook.sh' }] }], Stop: [{ hooks: [{ type: 'command', command: '/other/stop.sh' }] }] } };
  fs.writeFileSync(path.join(codexHome, 'hooks.json'), JSON.stringify(existing));
  fs.writeFileSync(path.join(codexHome, 'config.toml'), 'model = "x"\n\n[hooks.state."/elsewhere:pre_tool_use:0:0"]\ntrusted_hash = "sha256:keep"\n');
  const options = { codexHome, nodeExecutable: '/x/node', scriptPath: '/x/terminal-guard-hook.js', platform: 'darwin', write: (file, content) => { fs.writeFileSync(file, content); return { changed: true }; } };
  const first = installer.installCodexTerminalGuard(options);
  assert.equal(first.installed, true);
  const hooks = JSON.parse(fs.readFileSync(path.join(codexHome, 'hooks.json'), 'utf8'));
  assert.equal(hooks.hooks.PreToolUse[0].hooks[0].command, '/other/hook.sh', 'existing group positions are kept');
  assert.ok(installer.isGuardHandler(hooks.hooks.PreToolUse[1].hooks[0]));
  assert.ok(installer.isGuardHandler(hooks.hooks.SessionStart[0].hooks[0]));
  assert.deepEqual(hooks.hooks.Stop, existing.hooks.Stop);
  const toml = fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8');
  assert.match(toml, /\[features\]\s*\nhooks = true/u);
  assert.match(toml, /trusted_hash = "sha256:keep"/u);
  const hooksPath = path.join(codexHome, 'hooks.json');
  const handler = hooks.hooks.PreToolUse[1].hooks[0];
  assert.ok(toml.includes(`[hooks.state.${JSON.stringify(`${hooksPath}:pre_tool_use:1:0`)}]\ntrusted_hash = ${JSON.stringify(installer.guardHookHash('pre_tool_use', handler))}`));
  // Keys are TOML strings, so Windows backslashes appear escaped.
  const key = suffix => JSON.stringify(`${hooksPath}:${suffix}`).slice(1, -1);
  assert.ok(toml.includes(key('session_start:0:0')) && toml.includes(key('user_prompt_submit:0:0')));
  // Idempotent, and a moved runtime path is replaced in place with a new hash.
  assert.equal(installer.installCodexTerminalGuard(options).changed, false);
  installer.installCodexTerminalGuard({ ...options, nodeExecutable: '/y/node' });
  const moved = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
  assert.equal(moved.hooks.PreToolUse.length, 2);
  assert.ok(moved.hooks.PreToolUse[1].hooks[0].command.includes(`'${path.resolve('/y/node')}'`), 'resolved runtime path is quoted');
  const movedToml = fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8');
  assert.equal(movedToml.split(key('pre_tool_use:1:0')).length, 2, 'one trust section per key');
  assert.ok(movedToml.includes(installer.guardHookHash('pre_tool_use', moved.hooks.PreToolUse[1].hooks[0])));
  // Invalid JSON is never overwritten; Windows is skipped.
  fs.writeFileSync(hooksPath, '{ broken');
  assert.equal(installer.installCodexTerminalGuard(options).reason, 'invalid-hooks-json');
  assert.equal(fs.readFileSync(hooksPath, 'utf8'), '{ broken');
  assert.equal(installer.installCodexTerminalGuard({ ...options, platform: 'win32' }).installed, false);

  // Default folder: never the home directory, which Claude cannot remember as trusted.
  const home = path.join(temp, 'home');
  fs.mkdirSync(home);
  assert.equal(defaultTerminalCwd({ home }), path.join(home, DEFAULT_FOLDER_NAME));
  assert.ok(fs.statSync(path.join(home, DEFAULT_FOLDER_NAME)).isDirectory());
  const blocked = path.join(temp, 'blocked');
  fs.mkdirSync(blocked);
  fs.writeFileSync(path.join(blocked, DEFAULT_FOLDER_NAME), 'file');
  assert.equal(defaultTerminalCwd({ home: blocked }), blocked, 'falls back to home when the folder is unusable');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

// Panel membership changes reach the agent on its next turn.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-roster-'));
  try {
    const env = { WHITEBOX_SURFACE_ID: 'terminal:me', WHITEBOX_PANEL_DIRECTORY: dir };
    const file = path.join(dir, `${Buffer.from('terminal:me').toString('base64url')}.access.json`);
    const publish = (groupId, groupName, members) => fs.writeFileSync(file, JSON.stringify({ id: 'terminal:me', groupId, groupName, updatedAt: Date.now(),
      members: [{ id: 'terminal:me', title: 'me' }, ...members] }));
    const turn = () => guard.respond({ hook_event_name: 'UserPromptSubmit', prompt: 'hello' }, env).hookSpecificOutput.additionalContext;
    publish('p1', '패널 1', [{ id: 'terminal:a', title: 'Claude A', provider: 'claude' }]);
    assert.match(guard.respond({ hook_event_name: 'SessionStart' }, env).hookSpecificOutput.additionalContext, /this terminal is in "패널 1"\. Other terminals in it now: "Claude A" \(terminal:a, claude\)/u);
    assert.doesNotMatch(turn(), /Whitebox panel/u, 'nothing changed: nothing said');
    publish('p1', '패널 1', [{ id: 'terminal:a', title: 'Claude A', provider: 'claude' }, { id: 'terminal:b', title: 'Codex B', provider: 'codex' }]);
    assert.match(turn(), /Whitebox panel change in "패널 1": joined: "Codex B" \(terminal:b, codex\)\./u, 'a terminal moved in is announced');
    assert.doesNotMatch(turn(), /Whitebox panel/u, 'announced once');
    publish('p1', '패널 1', [{ id: 'terminal:b', title: 'Codex B', provider: 'codex' }]);
    assert.match(turn(), /left: terminal:a\./u, 'a terminal moved out is announced');
    publish('p2', '패널 2', [{ id: 'terminal:c', title: 'Claude C' }]);
    assert.match(turn(), /this terminal was moved to the panel "패널 2"\. Other terminals in it now: "Claude C" \(terminal:c\)/u, 'this terminal moving is announced');
    fs.writeFileSync(file, JSON.stringify({ id: 'terminal:me', groupId: 'p3', members: [{ id: 'terminal:d' }], updatedAt: Date.now() - 60000 }));
    assert.doesNotMatch(turn(), /Whitebox panel/u, 'a stale roster (app closed) says nothing');
    console.log('PASS terminal guard hook: panel membership changes are told to the agent once');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log('terminal guard hook tests passed');
