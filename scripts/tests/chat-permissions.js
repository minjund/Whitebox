'use strict';
// The permissions a new chat can be started with (src/chatPermissions.js). The
// help texts are cut from the real ones; no CLI runs and no real setting is read.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { cliHelp, permissionChoices } = require('../../src/chatPermissions');
const { claudeOptions, codexOptions } = require('../../src/chatOptions');
const { ChatProviders } = require('../../src/chatProviders');
const { launchCommand } = require('../../src/chatStart');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { accountsHome } = require('./chat-accounts');

// Claude Code 2.1.357 and Codex 0.179.0.
const CLAUDE = `Options:
  --allow-dangerously-skip-permissions  Enable bypassing all permission checks
  --permission-mode <mode>              Permission mode to use for the session
                                        (choices: "acceptEdits", "auto",
                                        "bypassPermissions", "manual",
                                        "dontAsk", "plan")
  --permission-prompts <target>         Who answers permission prompts with
                                        --print: "host" or "none" (choices: "host", "none", default: "host")
`;
const CODEX = `Options:
  -s, --sandbox <SANDBOX_MODE>
          Select the sandbox policy to use when executing model-generated shell commands

          [possible values: read-only, workspace-write, danger-full-access]

      --approve-for-me
          Route approval requests through automatic review using the workspace-write sandbox.

      --dangerously-bypass-approvals-and-sandbox
          Skip all confirmation prompts and execute commands without sandboxing.

  -a, --ask-for-approval <APPROVAL_POLICY>
          Possible values:
          - on-request: The model decides when to ask the user for approval
          - never:      Never ask for user approval
`;
const VERSION = 'codex-cli 0.179.0';
const FLAGS = {
  claude: { plan: '--permission-mode plan', ask: '--permission-mode manual', edits: '--permission-mode acceptEdits', auto: '--permission-mode auto', bypass: '--permission-mode bypassPermissions' },
  // Plan mode is turned on in Codex itself (chat-plan-mode.js).
  codex: { plan: '', 'read-only': '--sandbox read-only --ask-for-approval on-request', ask: '--sandbox workspace-write --ask-for-approval on-request', auto: '--approve-for-me', bypass: '--dangerously-bypass-approvals-and-sandbox' },
};
const BEFORE = { claude: 'claude', codex: 'codex -c check_for_update_on_startup=false' };

function registerChatPermissionTests({ test }) {
  const scenario = (name, action) => test(`chat permission: ${name}`, async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-permission-')));
    try { await action(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  scenario('only what the installed CLI names is offered', async root => {
    const ids = (provider, help, version = VERSION) => permissionChoices(provider, help, version).map(item => item.id);
    for (const [provider, help] of [['claude', CLAUDE], ['codex', CODEX]]) {
      const choices = permissionChoices(provider, help, VERSION);
      assert.deepEqual(Object.fromEntries(choices.map(item => [item.id, item.flags.join(' ')])), FLAGS[provider]);
      assert.deepEqual(choices.filter(item => item.danger).map(item => item.id), ['bypass']);
      for (const none of ['', 'command not found', null]) assert.deepEqual(ids(provider, none, ''), []);
    }
    const older = CLAUDE.replace('"manual"', '"default"').replace('"auto",', '');
    assert.deepEqual(permissionChoices('claude', older).map(item => item.flags[1]), ['plan', 'default', 'acceptEdits', 'bypassPermissions'], 'an older Claude: its own word, no auto');
    assert.deepEqual(ids('claude', CLAUDE.replace('"manual",', '')), ['plan', 'edits', 'auto', 'bypass'], 'no mode that asks');
    assert.deepEqual(ids('codex', CODEX.replace(/ {6}--approve-for-me/u, '      --other')), ['plan', 'read-only', 'ask', 'bypass']);
    assert.deepEqual(ids('codex', CODEX.replace('- on-request:', '- on-failure:')), ['plan', 'auto', 'bypass']);
    // Plan mode goes by the version it was seen to work in; one that is not known is not enough.
    for (const [version, there] of [['codex-cli 0.179.0', true], ['codex-cli 0.180.1', true], ['codex-cli 1.0.0', true], ['codex-cli 0.178.9', false], ['', false], [undefined, false], ['codex', false]]) assert.equal(permissionChoices('codex', CODEX, version)[0].id === 'plan', there, version);
    // The CLI is really asked, on Windows through the .cmd that npm installs.
    const windows = process.platform === 'win32', folder = path.join(root, "a folder (it's)"), file = path.join(folder, windows ? 'claude.cmd' : 'claude'); fs.mkdirSync(folder);
    fs.writeFileSync(file, windows ? '@echo said %*\r\n' : '#!/bin/sh\necho "said $*"\n', { mode: 0o755 });
    assert.equal((await cliHelp(file)).trim(), 'said --help'); assert.equal((await cliHelp(file, process.env, process.platform, '--version')).trim(), 'said --version'); assert.equal(await cliHelp(path.join(root, 'none')), '');
  });

  scenario('the usual permission is told only where the settings say it', async root => {
    const file = (name, text) => fs.writeFileSync(path.join(root, name), text), claude = async settings => { file('settings.json', JSON.stringify(settings)); return claudeOptions(root, {}); };
    const managed = ['/Library/Application Support/ClaudeCode/managed-settings.json', '/Library/Managed Preferences/com.anthropic.claudecode.plist', '/etc/claude-code/managed-settings.json', 'C:\\Program Files\\ClaudeCode\\managed-settings.json'].some(item => fs.existsSync(item));
    for (const [mode, id] of [['bypassPermissions', 'bypass'], ['acceptEdits', 'edits'], ['default', 'ask'], ['plan', 'plan'], ['auto', 'auto'], ['dontAsk', ''], ['new', ''], [undefined, '']]) assert.equal((await claude({ permissions: { defaultMode: mode } })).permission, managed ? '' : id, mode);
    const off = await claude({ permissions: { defaultMode: 'bypassPermissions', disableBypassPermissionsMode: 'disable' } });
    assert.deepEqual([off.permission, off.noPermissions], ['', ['bypass']]);
    const codex = async text => { file('config.toml', text); return (await codexOptions(root)).permission; };
    assert.equal(await codex('approval_policy = "never"\nsandbox_mode = "danger-full-access"\n'), 'bypass');
    assert.equal(await codex('approval_policy = "on-request"\nsandbox_mode = "workspace-write"\n'), 'ask');
    for (const text of ['', 'approval_policy = "never"\n', 'profile = "x"\napproval_policy = "never"\nsandbox_mode = "danger-full-access"\n', '[profiles.x]\napproval_policy = "never"\nsandbox_mode = "danger-full-access"\n',
      'approvals_reviewer = "auto_review"\napproval_policy = "on-request"\nsandbox_mode = "workspace-write"\n']) assert.equal(await codex(text), '', text);
  });

  const providers = options => new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, resolve: id => `/app/${id}`, models: async () => ({}), claudeList: async () => [], version: async () => '', options: async () => ({}),
    help: async (file, env, platform, option) => option === '--version' ? VERSION : file.endsWith('codex') ? CODEX : CLAUDE, ...options });
  function world(root, options = {}, accounts = null) {
    const live = { id: 'terminal:new', creationId: '', pid: 100, status: 'running', outputSequence: 1 }, commands = [], created = [], directory = path.join(root, randomUUID());
    const make = () => new TerminalCollaboration({ directory, enableControl: false, accounts, chatProviders: providers(options),
      manager: () => ({ list: () => created.length ? [live] : [], get: async id => id === live.id && created.length ? live : null, command: async (_id, command) => { commands.push(command); return { ok: true, deliveryState: 'accepted' }; } }),
      activity: { observe: async () => new Map() }, completion: { observe: async () => ({ available: false }) }, monitor: { scan: () => ({ available: true, processes: [] }) },
      createTerminal: async options => { created.push(options); live.creationId = options.creationId; return live; } });
    const app = make(); app.starts.platform = 'darwin';
    return { app, make, commands, created, sync: () => app.sync({ groups: [{ id: 'panel', cwd: '/', members: [live] }], frames: [] }), request: extra => ({ id: randomUUID(), provider: 'claude', cwd: root, message: '안녕', ...extra }) };
  }

  scenario('the lists name them, and a chat starts with the flags of the picked one only', async root => {
    const list = await providers({ options: async () => ({ claude: { permission: 'bypass' }, codex: {} }) }).list();
    assert.deepEqual(list.map(item => [item.id, item.permissions.map(({ id, danger, ...more }) => [id, danger, more]), item.defaultPermission]), [
      ['claude', Object.keys(FLAGS.claude).map(id => [id, id === 'bypass', {}]), 'bypass'], ['codex', Object.keys(FLAGS.codex).map(id => [id, id === 'bypass', {}]), '']]);
    assert.deepEqual((await providers({ options: async () => ({ claude: { noPermissions: ['bypass'] } }) }).list())[0].permissions.map(item => item.id), ['plan', 'ask', 'edits', 'auto']);
    for (const provider of ['claude', 'codex']) for (const permission of [undefined, null, '', ...Object.keys(FLAGS[provider])]) {
      const w = world(root), started = await w.app.chatStart(w.request({ provider, permission }));
      assert.equal(started.ok, true, started.error); await w.sync();
      assert.deepEqual(w.commands, [[BEFORE[provider], permission && FLAGS[provider][permission]].filter(Boolean).join(' ')]);
      assert.equal('permission' in started.job.start, Boolean(permission));
    }
    // Beside everything else, and the same words in every shell.
    const line = launchCommand('claude', { model: 'opus[1m]', effort: 'high', ultracode: true, permissionFlags: ['--permission-mode', 'plan'] }, { platform: 'linux' });
    assert.equal(line, `claude --model 'opus[1m]' --effort high --permission-mode plan --settings '{"ultracode": true}'`);
    if (process.platform !== 'win32') for (const shell of ['zsh', 'bash', 'fish', 'pwsh']) {
      const ran = spawnSync(shell, ['-c', line.replace(/^claude/u, '/usr/bin/printf "<%s>"')], { cwd: root, encoding: 'utf8', timeout: 20_000 });
      if (!ran.error) assert.equal(ran.stdout, '<--model><opus[1m]><--effort><high><--permission-mode><plan><--settings><{"ultracode": true}>', shell);
    }
  });

  scenario('a --help that could not be read is not "none": no list, and nothing starts without what was asked for', async root => {
    const fields = list => list.map(item => 'permissions' in item ? item.permissions.map(choice => choice.id) : 'not known');
    // Read, but the CLI has none of them.
    assert.deepEqual(fields(await providers({ help: async () => 'Usage: some older CLI' }).list()), [[], []]);
    for (const help of [async () => '', async () => { throw new Error('no'); }]) {
      let asked = 0; const w = world(root, { help: async () => { asked++; return help(); } });
      assert.deepEqual(fields(await w.app.providers.list()), ['not known', 'not known']); assert.equal(asked, 2);
      for (const [provider, permission] of [['claude', 'plan'], ['codex', 'read-only'], ['claude', 'bypass']]) {
        const result = await w.app.chatStart(w.request({ provider, permission }));
        assert.deepEqual([result.ok, result.code, result.returnText], [false, 'PERMISSION_UNAVAILABLE', true]);
      }
      assert.equal(w.created.length, 0);
      assert.equal((await w.app.chatStart(w.request())).ok, true, 'nothing picked: as ever'); await w.sync(); assert.deepEqual(w.commands, ['claude']);
    }
    // The start reads it once more, at once.
    let answers = ['', CLAUDE], asked = 0; const claude = async (file, env, platform, option) => option === '--version' ? VERSION : file.endsWith('codex') ? CODEX : (asked++, answers.shift() ?? '');
    const w = world(root, { help: claude });
    assert.deepEqual(fields(await w.app.providers.list()), ['not known', Object.keys(FLAGS.codex)]);
    assert.equal((await w.app.chatStart(w.request({ permission: 'plan' }))).ok, true); await w.sync();
    assert.deepEqual([w.commands, asked], [[`claude ${FLAGS.claude.plan}`], 2]);
    assert.deepEqual(fields(await w.app.providers.list())[0], Object.keys(FLAGS.claude)); assert.equal(asked, 2, 'and what it read is kept');
    // The lists read it again by themselves soon, not on every look.
    let time = 0; answers = ['', CLAUDE]; asked = 0; const list = providers({ now: () => time, help: claude });
    await list.list(); time += 4_000; assert.equal(fields(await list.list())[0], 'not known'); assert.equal(asked, 1);
    time += 2_000; assert.deepEqual(fields(await list.list())[0], Object.keys(FLAGS.claude));
    // Codex's version is its own reading: without it Plan mode alone is missing, until it is read.
    const versions = ['', '', VERSION]; time = 0; const codex = async (file, env, platform, option) => option === '--version' ? versions.shift() : CODEX, late = world(root, { now: () => time, help: codex });
    assert.deepEqual(fields(await late.app.providers.list())[1], Object.keys(FLAGS.codex).slice(1));
    assert.equal((await late.app.chatStart(late.request({ provider: 'codex', permission: 'plan' }))).code, 'PERMISSION_UNAVAILABLE'); assert.equal(late.created.length, 0);
    assert.equal((await late.app.chatStart(late.request({ provider: 'codex', permission: 'plan' }))).ok, true); assert.deepEqual(fields(await late.app.providers.list())[1], Object.keys(FLAGS.codex));
    // A slow one holds up the lists for a moment only; a start waits for that same reading.
    let answer; asked = 0; const slow = world(root, { help: async file => file.endsWith('codex') ? CODEX : (asked++, new Promise(resolve => { answer = resolve; })) }), began = Date.now();
    assert.equal(fields(await slow.app.providers.list())[0], 'not known'); assert.ok(Date.now() - began < 8_000);
    const starting = slow.app.chatStart(slow.request({ permission: 'edits' })); await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(slow.created.length, 0);
    answer(CLAUDE); assert.equal((await starting).ok, true); await slow.sync();
    assert.deepEqual([slow.commands, asked], [[`claude ${FLAGS.claude.edits}`], 1]);
  });

  scenario('anything else is refused before a terminal is made', async root => {
    const w = world(root, { options: async () => ({ claude: { noPermissions: ['auto'] } }) });
    for (const [extra, code] of [[{ permission: 'read-only' }], [{ permission: 'edits', provider: 'codex' }], [{ permission: 'bypassPermissions' }], [{ permission: '--dangerously-skip-permissions' }], [{ permission: 'plan; rm -rf ~' }], [{ permission: 'dontAsk' }], [{ permission: 'constructor' }],
      [{ permission: 'auto' }], [{ permission: true }, 'INVALID_REQUEST'], [{ permission: ['plan'] }, 'INVALID_REQUEST'], [{ permission: { id: 'plan' } }, 'INVALID_REQUEST']]) {
      const result = await w.app.chatStart(w.request(extra));
      assert.deepEqual([result.ok, result.code, result.returnText], [false, code || 'PERMISSION_UNAVAILABLE', true], JSON.stringify(extra));
    }
    assert.equal(w.created.length, 0);
  });

  scenario('the same request is the same start; with another permission it is not, also after a restart', async root => {
    const w = world(root), request = w.request({ permission: 'edits' });
    assert.equal((await w.app.chatStart(request)).ok, true); await w.sync();
    assert.equal((await w.app.chatStart(request)).ok, true);
    for (const permission of ['', 'bypass']) assert.equal((await w.app.chatStart({ ...request, permission })).code, 'ID_CONFLICT');
    const again = w.make(), job = again.jobs.get(request.id);
    assert.deepEqual([job.state, job.code, job.start.permission], ['failed', 'APP_RESTARTED', 'edits']);
    assert.equal((await again.chatStart({ ...request, permission: 'bypass' })).code, 'ID_CONFLICT');
    assert.equal(w.commands.length, 1); assert.equal(w.created.length, 1);
  });

  scenario('the lists and the start follow the chosen account', async root => {
    const home = accountsHome(root), { chatStartOptions } = require('../../src/chatOptions');
    fs.writeFileSync(path.join(home.dirs.work, 'settings.json'), JSON.stringify({ permissions: { disableBypassPermissionsMode: 'disable' } }));
    const w = world(root, { options: account => account ? chatStartOptions(account) : {} }, home.accounts);
    assert.equal((await w.app.chatStart(w.request({ account: home.ids.work, permission: 'bypass' }))).code, 'PERMISSION_UNAVAILABLE');
    assert.equal((await w.app.chatStart(w.request({ account: home.ids.work, permission: 'plan' }))).ok, true); await w.sync();
    assert.match(w.commands[0], / claude --permission-mode plan$/u);
  });
}

module.exports = { registerChatPermissionTests };
