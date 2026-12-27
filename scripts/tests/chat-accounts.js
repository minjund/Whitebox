'use strict';
// The Claude account a new chat runs on (src/claudeAccounts.js, src/chatStart.js,
// src/chatProviders.js). Temporary homes and a stub `claude`; no real login.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { ClaudeAccounts, accountCommand, accountEnv, posixQuote } = require('../../src/claudeAccounts');
const { ClaudeProfileUsage, readClaudeLogin } = require('../../src/claudeProfileUsage');
const { claudeProfileId } = require('../../src/claudeHomes');
const { launchWords, readLaunch } = require('../../src/claudeLaunchArgs');
const { leftFolder } = require('../../src/claudeTranscripts');
const { ChatProviders } = require('../../src/chatProviders');
const { askClaude } = require('../../src/chatModels');
const { chatStartOptions } = require('../../src/chatOptions');
const { launchCommand, commandMissing } = require('../../src/chatStart');
const { earlierModelSettings } = require('../../src/claudeEarlierModels');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');

const STUB = '#!/bin/sh\nprintf "%s|%s|" "${CLAUDE_CONFIG_DIR-unset}" "${CLAUDE_SECURESTORAGE_CONFIG_DIR-unset}"; for a in "$@"; do printf "<%s>" "$a"; done\n';
// A home with a default account, a second one and one that was signed out.
function accountsHome(root) {
  const home = path.join(root, 'home'), dirs = { standard: path.join(home, '.claude'), work: path.join(home, '.claude-work'), out: path.join(home, '.claude-out') };
  for (const [name, dir] of Object.entries(dirs)) {
    fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
    const until = name === 'out' ? 1 : Date.now() + 9e6;
    fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'fake', refreshToken: 'fake', accountUuid: name, expiresAt: until, refreshTokenExpiresAt: until } }));
  }
  // Commands of the person's own, on the PATH of the app.
  const tools = path.join(root, 'tools'); fs.mkdirSync(tools);
  const usage = new ClaudeProfileUsage({ home, env: { PATH: tools }, readLogin: args => readClaudeLogin({ ...args, platform: 'linux' }), fetchImpl: async () => ({ ok: false, status: 429 }) });
  // An account without a Claude login that runs through a command of its own.
  const wrap = (name, script, windows = '') => {
    const dir = path.join(home, `.claude-${name}`), file = path.join(tools, `claude-${name}${process.platform === 'win32' ? '.cmd' : ''}`);
    fs.mkdirSync(path.join(dir, 'projects'), { recursive: true }); fs.writeFileSync(file, process.platform === 'win32' ? windows : script, { mode: 0o755 });
    dirs[name] = dir; ids[name] = claudeProfileId(dir);
    return file;
  };
  const ids = Object.fromEntries(Object.entries(dirs).map(([name, dir]) => [name, claudeProfileId(dir)]));
  return { home, dirs, ids, tools, wrap, usage, accounts: new ClaudeAccounts({ usage: () => usage }) };
}

function registerChatAccountTests({ test }) {
  const scenario = (name, action) => test(`Claude account: ${name}`, async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-account-')));
    try { await action(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  scenario('the folder reaches that one command only, in every shell', async root => {
    const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), STUB, { mode: 0o755 });
    const odd = path.join(root, `.claude-a b'c"d\\e $HOME \`x\``), choice = { model: 'opus[1m]', effort: 'high', codeMode: true };
    const args = '<--model><opus[1m]><--effort><high>', env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_CONFIG_DIR: '/before', CLAUDE_SECURESTORAGE_CONFIG_DIR: '/before-too' };
    let ran = 0;
    if (process.platform !== 'win32') for (const [shell, ...flags] of [['zsh', '-f'], ['bash', '--norc'], ['sh'], ['fish', '--no-config'], ['pwsh', '-NoProfile']]) {
      const pwsh = shell === 'pwsh', platform = pwsh ? 'win32' : 'linux';
      const after = pwsh ? 'Write-Host -NoNewline "[$env:CLAUDE_CONFIG_DIR|$env:CLAUDE_SECURESTORAGE_CONFIG_DIR]"' : 'printf "[%s|%s]" "$CLAUDE_CONFIG_DIR" "$CLAUDE_SECURESTORAGE_CONFIG_DIR"';
      for (const [account, folder] of [[{ dir: odd, isDefault: false }, odd], [{ dir: path.join(root, '.claude'), isDefault: true }, 'unset']]) {
        const result = spawnSync(shell, [...flags, pwsh ? '-Command' : '-c', `${accountCommand(account, launchCommand('claude', choice, { platform }), platform)}; ${after}`], { cwd: root, encoding: 'utf8', timeout: 20000, env });
        if (['ENOENT', 'EACCES'].includes(result.error?.code)) continue; // Not on this computer.
        assert.equal(result.stdout.replace(/\n/gu, ''), `${folder}|unset|${args}[/before|/before-too]`, `${shell}: ${result.stderr}`); ran++;
      }
    }
    if (process.platform !== 'win32') assert.ok(ran >= 4, 'at least two shells were checked');
    // The same line in the PowerShell that Whitebox opens on Windows, with a stand-in started through a .cmd as npm installs one.
    if (process.platform === 'win32') {
      fs.writeFileSync(path.join(bin, 'stub.js'), 'console.log(JSON.stringify([process.env.CLAUDE_CONFIG_DIR ?? null, process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR ?? null, process.argv.slice(2)]))');
      fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0stub.js" %*\r\n`);
      const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH'), folder = path.join(root, ".claude-O'Neil $HOME `x` b"), resumed = path.join(root, "it's a file.jsonl");
      for (const [shell, required] of [['powershell.exe', true], ['pwsh.exe', false]]) for (const [account, expected] of [[{ dir: folder, isDefault: false }, folder], [{ dir: path.join(root, '.claude'), isDefault: true }, null]]) {
        const line = accountCommand(account, launchCommand('claude', { model: 'opus[1m]', effort: 'high' }, { platform: 'win32', more: ['--resume', resumed, '--fork-session'] }), 'win32');
        const after = 'Write-Output "[$env:CLAUDE_CONFIG_DIR|$env:CLAUDE_SECURESTORAGE_CONFIG_DIR]"';
        const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`${line}\n${after}`, 'utf16le').toString('base64')],
          { cwd: root, encoding: 'utf8', timeout: 60000, env: { ...process.env, [pathKey]: `${bin};${process.env[pathKey]}`, CLAUDE_CONFIG_DIR: 'C:\\before', CLAUDE_SECURESTORAGE_CONFIG_DIR: 'C:\\before-too' } });
        if (!required && result.error?.code === 'ENOENT') continue; // Not on this computer.
        const [ranWith, restored] = String(result.stdout).trim().split(/\r?\n/u);
        assert.deepEqual([JSON.parse(ranWith || 'null'), restored], [[expected, null, ['--model', 'opus[1m]', '--effort', 'high', '--resume', resumed, '--fork-session']], '[C:\\before|C:\\before-too]'], `${shell}: ${result.error || result.stderr}`);
      }
    }
    // The text for PowerShell, where a typographic quote ends a string too. The default account has no folder set.
    const windows = accountCommand({ dir: "C:\\Users\\O'Neil \u2019A\\.claude-b", isDefault: false }, 'claude', 'win32');
    assert.match(windows, /CLAUDE_CONFIG_DIR = 'C:\\Users\\O''Neil \u2019\u2019A\\\.claude-b';.*; claude \} finally \{ \$env:CLAUDE_CONFIG_DIR, \$env:CLAUDE_SECURESTORAGE_CONFIG_DIR = \$before \} \}$/u);
    assert.match(accountCommand({ dir: 'C:\\Users\\a\\.claude', isDefault: true }, 'claude', 'win32'), /CLAUDE_CONFIG_DIR = \$null;/u);
    assert.throws(() => accountCommand({ dir: '/a\nrm -rf b', isDefault: false }, 'claude', 'linux'), /실행할 수 없어요/u);
    const inner = accountEnv({ dir: '/x/.claude-b', isDefault: false }, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/before', CLAUDE_SECURESTORAGE_CONFIG_DIR: '/s' });
    assert.deepEqual(inner, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/x/.claude-b' });
    assert.deepEqual(accountEnv({ dir: '/x/.claude', isDefault: true }, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/before' }), { PATH: '/bin' });
    for (const text of ['env: claude: No such file or directory', "env: 'claude': No such file or directory"]) assert.equal(commandMissing(text, 'claude'), true);
  });

  scenario('only known ids are accepted, and a signed-out one is told apart from a missing one', async root => {
    const { accounts, dirs, ids } = accountsHome(root);
    assert.deepEqual(await accounts.get(ids.work), { id: ids.work, dir: dirs.work, isDefault: false, name: 'work', signedIn: true });
    assert.deepEqual([(await accounts.get(ids.standard)).isDefault, (await accounts.get(ids.out)).signedIn], [true, false]);
    for (const bad of [dirs.work, '../work', '', null, {}, ids.work.toUpperCase() + 'x', '0'.repeat(12)]) assert.equal(await accounts.get(bad), null);
    fs.rmSync(dirs.work, { recursive: true });
    assert.equal(await accounts.get(ids.work), null, 'its folder is gone');
  });

  scenario('the model and option lists are those of the chosen account', async root => {
    const { accounts, dirs, ids } = accountsHome(root), asked = [];
    fs.writeFileSync(path.join(dirs.work, 'settings.json'), JSON.stringify({ model: 'haiku' }));
    fs.writeFileSync(path.join(dirs.standard, 'settings.json'), JSON.stringify({ model: 'opus' }));
    const named = [{ id: 'default', label: 'Opus 5.6' }, { id: 'opus', label: 'Opus 5.6', efforts: ['low', 'high'] }, { id: 'haiku', label: 'Haiku 5.5', efforts: [] }];
    const list = new ChatProviders({ platform: 'darwin', env: { PATH: '/app', CLAUDE_CONFIG_DIR: '/before' }, resolve: id => `/app/${id}`, version: async () => '2.1.357', options: chatStartOptions,
      claudeList: async (_file, env) => { asked.push(env.CLAUDE_CONFIG_DIR); return named; } });
    const work = await accounts.get(ids.work), standard = await accounts.get(ids.standard);
    const claude = async account => (await list.list({ account })).find(item => item.id === 'claude');
    assert.equal((await claude(work)).defaultModel.id, 'haiku'); assert.equal((await claude(standard)).defaultModel.id, 'opus');
    await claude(work);
    assert.deepEqual(asked, [dirs.work, undefined], 'each account is asked once, on its own folder');
    assert.equal(await list.accepts('claude', { effort: 'high', account: work }), false, 'its default model has no levels');
    assert.equal(await list.accepts('claude', { effort: 'high', account: standard }), true);
  });

  scenario('the flags of a running Claude are carried or named, never lost silently', async root => {
    const file = path.join(root, 'a file.json'), folder = path.join(root, 'two words'); fs.writeFileSync(file, '{}'); fs.mkdirSync(folder);
    const read = (words, exact = true, more = {}) => { const { args, dropped, bypass } = readLaunch(words, { exact, cwd: root, platform: 'darwin', ...more }); return [args, dropped, bypass]; };
    const words = ['--model', 'opus', '--add-dir', folder, 'gone', '--mcp-config', file, '--append-system-prompt', "it's --verbose", '--allowedTools', 'Read', 'Bash(git log:*)', '--ide', '--agents', '{}', '-c', '--dangerously-skip-permissions', '--', '--chrome'];
    assert.deepEqual(read(words), [['--mcp-config', file, '--append-system-prompt', "it's --verbose", '--allowedTools', 'Read Bash(git log:*)', '--ide'], ['--add-dir', '--agents'], true]);
    // From the process list the words are split at their spaces: free text and all after it are named only.
    const split = list => list.join(' ').split(' ');
    assert.deepEqual(read(split(['--add-dir', folder, '--mcp-config', file, '--allowedTools', 'Bash(git log:*)', '--append-system-prompt', 'say --ide', '--chrome']), false),
      [['--add-dir', folder, '--mcp-config', file, '--allowedTools', 'Bash(git log:*)'], ['--append-system-prompt', '--ide', '--chrome'], false]);
    assert.deepEqual(read(['--mcp-config', '{"key":"secret"}', '--settings', '{"fastMode": true}']), [[], ['--mcp-config'], false], 'written-out settings are never copied');
    assert.deepEqual(readLaunch(['--settings', '{"fastMode": true, "ultracode": true}'], { exact: true }).settings, { fast: true, ultracode: true });
    assert.deepEqual(readLaunch(split(['--settings', '{"fastMode": true, "ultracode": true}']), {}).settings, { fast: true, ultracode: true });
    assert.deepEqual(readLaunch(['--settings', 'C:\\app\\claude-own-models-fast.settings.json'], { exact: true, platform: 'win32', directory: 'C:\\app' }).settings, { fast: true, ultracode: false });
    assert.deepEqual(read(['--append-system-prompt', 'say "hi"', '--agent', 'x'], true, { platform: 'win32' }), [['--agent', 'x'], ['--append-system-prompt'], false], 'PowerShell would lose the quotes');
    // What the launcher left out of its record is named, never passed on as the person's text.
    for (const name of ['--append-system-prompt', '--system-prompt']) for (const left of [[name, '{}'], [`${name}={}`]]) assert.deepEqual(read([...left, '--ide']), [['--ide'], [name], false]);
    assert.deepEqual([readLaunch(['--worktree', 'a'], { exact: true }).worktree, readLaunch(['--ide'], { exact: true }).worktree], [true, false]);
    assert.deepEqual(read(['--append-system-prompt', 'two\nlines']), [[], ['--append-system-prompt'], false]);
    // Whitebox's launcher left the exact words; those of an older process with the same number are not taken.
    const child = { pid: 9, parentPid: 8, ancestorPids: [8, 7], startedAt: new Date().toISOString() }, saved = path.join(root, '8.launch.json');
    const rows = [{ pid: 9, commandLine: `claude --ide --settings {"hooks":{}}` }, { pid: 7, commandLine: 'zsh -c node /app/bin/panel-provider.js claude --ide' }, { pid: 8, commandLine: '/x/node /app/bin/panel-provider.js claude --add-dir /a b' }];
    fs.writeFileSync(saved, JSON.stringify({ at: Date.now(), args: words }));
    assert.deepEqual(await launchWords(child, { activityRows: rows }, { directory: root, platform: 'darwin' }), { words, exact: true });
    fs.writeFileSync(saved, JSON.stringify({ at: 5, args: words }));
    assert.deepEqual(await launchWords(child, { activityRows: rows }, { directory: root, platform: 'darwin' }), { words: ['--add-dir', '/a', 'b'], exact: false }, "not the arguments Whitebox's launcher added");
    assert.deepEqual(await launchWords(child, null, { directory: root, platform: 'win32', run: (_file, _args, _options, done) => done(null, '"C:\\Program Files\\claude.exe" --add-dir "C:\\a b"\r\n') }), { words: ['--add-dir', 'C:\\a b'], exact: true });
    assert.equal(await launchWords(child, null, { directory: root, platform: 'darwin' }), null);
  });

  scenario('a conversation that left its folder is told by Claude\'s own rows', async root => {
    const file = path.join(root, 'a.jsonl'), rows = (...list) => { fs.writeFileSync(file, list.map(row => `${JSON.stringify(row)}\n`).join('')); return at => leftFolder(file, at); };
    const said = cwd => ({ type: 'user', uuid: randomUUID(), cwd, message: { role: 'user', content: 'x "type":"relocated"' } }), moved = relocatedCwd => ({ type: 'relocated', relocatedCwd }), tree = worktreePath => ({ type: 'worktree-state', worktreeSession: worktreePath && { worktreePath } });
    assert.equal(rows(said('/w'), said('/w/sub'))('/w'), false, 'a cd inside a tool moves nothing');
    assert.equal(rows(said('/w'), moved('/w/sub'))('/w/sub'), true, '/cd');
    assert.equal(rows(said('/w'), moved('/w/sub'))('/w'), false, 'resumed in the first folder again');
    assert.equal(rows(said('/w'), moved('/w/t'), tree('/w/t'))('/w/t'), true, 'a worktree');
    assert.equal(rows(tree('/w/t'), said('/w/t'))('/w/t'), true, 'begun in a worktree');
    assert.equal(rows(said('/w'), moved('/w/t'), tree('/w/t'), tree(null), moved('/w'))('/w'), false, 'and back out of it');
  });

  // The start itself, up to the command typed into the shell.
  function world(root, home, platform = 'darwin') {
    const live = { id: 'terminal:new', creationId: '', pid: 100, status: 'running', outputSequence: 1 }, commands = [], created = [];
    const app = new TerminalCollaboration({ directory: path.join(root, 'state'), enableControl: false, accounts: home.accounts,
      manager: () => ({ list: () => created.length ? [live] : [], get: async id => id === live.id && created.length ? live : null, command: async (_id, command) => { commands.push(command); return { ok: true, deliveryState: 'accepted' }; } }),
      activity: { observe: async () => new Map() }, completion: { observe: async () => ({ available: false }) }, monitor: { scan: () => ({ available: true, processes: [] }) },
      chatProviders: { problem: async () => '', list: async () => [], accepts: async () => true },
      createTerminal: async options => { created.push(options); live.creationId = options.creationId; return live; } });
    app.starts.platform = platform;
    const sync = () => app.sync({ groups: [{ id: 'panel', cwd: '/', members: created.length ? [live] : [] }], frames: [] });
    const request = extra => ({ id: randomUUID(), provider: 'claude', cwd: root, message: '안녕', ...extra });
    return { app, commands, created, sync, request };
  }
  scenario('a new chat starts on the chosen account; without one the command is unchanged', async root => {
    const home = accountsHome(root);
    for (const [account, before] of [[home.ids.work, ` env -u CLAUDE_SECURESTORAGE_CONFIG_DIR CLAUDE_CONFIG_DIR=${posixQuote(home.dirs.work)} claude`], [home.ids.standard, ' env -u CLAUDE_SECURESTORAGE_CONFIG_DIR -u CLAUDE_CONFIG_DIR claude'], [undefined, 'claude']]) {
      const w = world(path.join(root, randomUUID()), home), request = { ...w.request({ account, model: 'opus' }), cwd: root };
      assert.equal((await w.app.chatStart(request)).ok, true); await w.sync();
      assert.deepEqual(w.commands, [`${before} --model 'opus'`]);
      assert.equal((await w.app.chatStart(request)).ok, true, 'the same request again is the same start');
      assert.equal((await w.app.chatStart({ ...request, account: home.ids.out })).code, 'ID_CONFLICT', 'but not on another account');
      assert.equal(w.created.length, 1);
    }
    // Windows: its settings file has the earlier models only where that account has none of its own.
    fs.writeFileSync(path.join(home.dirs.work, 'settings.json'), JSON.stringify({ modelPicker: { options: [] } }));
    const w = world(path.join(root, 'windows'), home, 'win32');
    await w.app.chatStart({ ...w.request({ account: home.ids.work }), cwd: root }); await w.sync();
    assert.match(w.commands[0], /^& \{ .*; claude --settings '.*claude-own-models\.settings\.json' \} finally \{/u);
    assert.deepEqual(earlierModelSettings(accountEnv({ dir: home.dirs.work, isDefault: false }, {})), {});
  });
  scenario('an account with a command of its own starts through that command, with Whitebox\'s settings in a file', async root => {
    // Its folder, and so the settings file, has a space and a quote in its name.
    const odd = path.join(root, "it's a home"); fs.mkdirSync(odd);
    const home = accountsHome(odd), file = home.wrap('gate', STUB.replace('printf "', 'printf "gate:'));
    assert.deepEqual(await home.accounts.get(home.ids.gate), { id: home.ids.gate, dir: home.dirs.gate, isDefault: false, name: 'gate', signedIn: true, wrapper: { name: 'claude-gate', file } });
    const w = world(odd, home), choice = { model: 'opus[1m]', effort: 'high', speed: '', ultracode: true, codeMode: true };
    const request = { ...w.request({ account: home.ids.gate, ...choice }), cwd: root };
    const started = await w.app.chatStart(request); assert.equal(started.ok, true, started.error); await w.sync();
    const settings = path.join(odd, 'state/claude-ultracode.settings.json'), before = ` env -u CLAUDE_SECURESTORAGE_CONFIG_DIR CLAUDE_CONFIG_DIR=${posixQuote(home.dirs.gate)} `;
    assert.deepEqual(w.commands, [`${before}CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude-gate --model 'opus[1m]' --effort high --settings ${posixQuote(settings)}`]);
    const said = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.deepEqual([said.ultracode, said.fastMode, said.modelPicker.options.length > 0], [true, undefined, true]);
    assert.match(JSON.stringify(said.hooks.PreToolUse), /--whitebox-terminal-guard/u, 'the launcher leaves the settings of a wrapper alone, so the guard is in them');
    assert.deepEqual(readLaunch(['--settings', settings], { exact: true, directory: path.join(odd, 'state') }).settings, { fast: false, ultracode: true }, 'known again when the account is changed');
    if (process.platform !== 'win32') for (const [shell, ...flags] of [['zsh', '-f'], ['bash', '--norc'], ['sh'], ['fish', '--no-config']]) {
      const ran = spawnSync(shell, [...flags, '-c', w.commands[0]], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PATH: `${home.tools}:${process.env.PATH}`, CLAUDE_CONFIG_DIR: '/before' } });
      if (!ran.error) assert.equal(ran.stdout, `gate:${home.dirs.gate}|unset|<--model><opus[1m]><--effort><high><--settings><${settings}>`, `${shell}: ${ran.stderr}`);
    }
    const windows = world(path.join(root, 'windows'), home, 'win32');
    await windows.app.chatStart({ ...windows.request({ account: home.ids.gate }), cwd: root }); await windows.sync();
    assert.match(windows.commands[0], /^& \{ .*; claude-gate --settings '.*claude\.settings\.json' \} finally \{/u);
    for (const text of ['env: claude-gate: No such file or directory', 'zsh: command not found: claude-gate']) assert.deepEqual([commandMissing(text, 'claude-gate'), commandMissing(text.replace('gate', 'other'), 'claude-gate')], [true, false]);
    // The command goes between the click and the terminal: `claude` alone would come up signed out.
    const late = world(path.join(root, 'late'), home), last = { ...late.request({ account: home.ids.gate }), cwd: root };
    await late.app.chatStart(last); fs.rmSync(file); home.usage.states.get(home.ids.gate).checkAt = 0; await late.sync();
    assert.deepEqual([late.commands.length, late.app.jobs.get(last.id).code], [0, 'ACCOUNT_LOGIN']);
    assert.equal((await late.app.chatStart({ ...late.request({ account: home.ids.gate }), cwd: root })).code, 'ACCOUNT_LOGIN');
  });
  scenario('its lists are asked through that command, and what it started ends with it', async root => {
    const home = accountsHome(root), asked = [];
    home.wrap('gate', '#!/bin/sh\n');
    const list = new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, resolve: id => `/app/${id}`, version: async () => '2.1.357', options: chatStartOptions, help: async () => '',
      claudeList: async (file, env, options) => { asked.push([file, env.CLAUDE_CONFIG_DIR, options.wrapped === true]); return [{ id: 'default', label: 'Opus 5.6' }, { id: 'opus', label: 'Opus 5.6', efforts: ['low'] }]; } });
    await list.list({ account: await home.accounts.get(home.ids.gate) }); await list.list({ account: await home.accounts.get(home.ids.work) });
    assert.deepEqual(asked, [[path.join(home.tools, process.platform === 'win32' ? 'claude-gate.cmd' : 'claude-gate'), home.dirs.gate, true], ['/app/claude', home.dirs.work, false]]);
    // The shell knows the command and the app does not: what it needs is looked for there too.
    assert.equal(accountEnv({ dir: '/x/.claude-b', isDefault: false, wrapper: { name: 'claude-b', file: '/s/claude-b', PATH: '/s' } }, { PATH: '/bin' }).PATH, ['/bin', '/s'].join(path.delimiter));
    if (process.platform === 'win32') return;
    const pid = path.join(root, 'pid'), file = home.wrap('waits', `#!/bin/sh\nsleep 60 & echo $! > '${pid}'\nwait\n`);
    assert.equal(await askClaude(file, process.env, { timeoutMs: 1500, wrapped: true }), null);
    const child = Number(fs.readFileSync(pid, 'utf8')); await new Promise(resolve => setTimeout(resolve, 200));
    assert.throws(() => process.kill(child, 0), { code: 'ESRCH' });
  });
  scenario('a signed-out, unknown or vanished account starts nothing and gives the words back', async root => {
    const home = accountsHome(root), w = world(root, home);
    for (const [extra, code] of [[{ account: home.ids.out }, 'ACCOUNT_LOGIN'], [{ account: '0'.repeat(12) }, 'ACCOUNT_NOT_FOUND'], [{ account: home.dirs.work }, 'ACCOUNT_NOT_FOUND'], [{ account: home.ids.work, provider: 'codex' }, 'INVALID_REQUEST']]) {
      const result = await w.app.chatStart(w.request(extra));
      assert.deepEqual([result.ok, result.code, result.returnText], [false, code, true]);
    }
    assert.equal(w.created.length, 0, 'no terminal was made');
    const request = w.request({ account: home.ids.work });
    await w.app.chatStart(request); fs.rmSync(home.dirs.work, { recursive: true }); await w.sync();
    const job = w.app.jobs.get(request.id);
    assert.deepEqual([w.commands.length, job.state, job.code, job.returnText], [0, 'failed', 'ACCOUNT_NOT_FOUND', true], 'gone before the command was typed');
  });
}

module.exports = { registerChatAccountTests, accountsHome, STUB };
