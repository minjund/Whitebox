#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { main: control } = require('./panel-control');
const { earlierModelSettings } = require('./claude-earlier-models');
const marker = '# Whitebox panel provider adapter';
const quote = value => "'" + value.replace(/'/g, "'\"'\"'") + "'";
function install({ directory, runtime = process.execPath, script = __filename, platform = process.platform }) {
  // POSIX adapters affect only Whitebox sessions; all other calls pass through.
  // Windows keeps its existing executable resolution until a native adapter is available.
  if (platform === 'win32') return [];
  fs.mkdirSync(directory, { recursive: true });
  return ['claude', 'codex'].map(provider => {
    const file = path.join(directory, provider);
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(marker)) throw new Error(`Cannot replace an unmanaged provider launcher: ${file}`);
    const text = `#!/bin/sh\n${marker}\nELECTRON_RUN_AS_NODE=1 exec ${quote(runtime)} ${quote(script)} ${provider} "$@"\n`;
    fs.writeFileSync(file, text, { mode: 0o755 }); fs.chmodSync(file, 0o755); return file;
  });
}
// Login shells may reorder PATH in user startup files. Set the app-owned path
// after their normal initialization, before accepting the first user command.
function workspaceOptions(options, directory, platform = process.platform) {
  if (platform === 'win32' || options.type !== 'shell' || !String(options.creationId || '').startsWith('workspace:') || options.initialCommand) return options;
  return { ...options, initialCommand: ` export PATH=${quote(directory)}:"$PATH"; export TERM_PROGRAM=Whitebox; clear` };
}
async function createWorkspaceTerminal(manager, options, directory) {
  const prepared = workspaceOptions(options, directory);
  const session = await manager.create(prepared);
  if (prepared !== options && !session.creationUnavailable) {
    const id = require('crypto').createHash('sha256').update(String(options.creationId)).digest('hex');
    const result = await manager.command(session.id, prepared.initialCommand, { deliveryId: `panel-init:${id}` });
    if (result?.ok === false || result?.deliveryState === 'unknown') throw new Error('Whitebox terminal initialization could not be confirmed. The existing session was preserved.');
  }
  return session;
}
function resolveProvider(provider, env = process.env, directory = path.join(require('os').homedir(), '.whitebox/bin')) {
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    if (!dir || path.resolve(dir) === path.resolve(directory)) continue;
    const candidate = path.join(dir, provider);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const fd = fs.openSync(candidate, 'r'), bytes = Buffer.alloc(300);
      let contents;
      try { contents = bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, 0)).toString(); } finally { fs.closeSync(fd); }
      if (contents.includes(marker)) continue;
      return candidate;
    } catch { /* Try the next actual provider installation. */ }
  }
  throw new Error(`${provider} executable was not found outside the Whitebox adapter directory`);
}
// Session-scoped Claude hooks that keep terminal operations inside Whitebox.
function guardSettings(command, tools = 'Bash') {
  const handler = [{ type: 'command', command, timeout: 30 }];
  return { hooks: { PreToolUse: [{ matcher: tools, hooks: handler }], SessionStart: [{ hooks: handler }], UserPromptSubmit: [{ hooks: handler }] } };
}
// The settings Whitebox itself passes to Claude, for a new chat with fast mode or
// Ultracode (src/chatStart.js), exactly as they are typed. '' for neither.
const startSettings = ({ speed = '', ultracode = false } = {}) => speed === 'fast' || ultracode ? `{${[speed === 'fast' && '"fastMode": true', ultracode && '"ultracode": true'].filter(Boolean).join(', ')}}` : '';
const FAST_SETTINGS = startSettings({ speed: 'fast' }), OWN_SETTINGS = [FAST_SETTINGS, startSettings({ ultracode: true }), startSettings({ speed: 'fast', ultracode: true })];
const GUARD = '--whitebox-terminal-guard';
function guardHookCommand(runtime = process.execPath) {
  return `ELECTRON_RUN_AS_NODE=1 ${quote(runtime)} ${quote(path.join(__dirname, 'terminal-guard-hook.js'))} ${GUARD}`;
}
// The same guard for a new chat on Windows, where no adapter stands before Claude
// (src/chatStart.js puts it in the chat's settings file). Claude runs a hook there in
// Git Bash, or in PowerShell without it: this line means the same in both. The .cmd
// makes PowerShell wait for Electron, a window program. {} for a path that a shell
// would read as something else.
function windowsGuardSettings(runtime = process.execPath, script = path.join(__dirname, 'terminal-guard-hook.cmd').replace(/([\\/])app\.asar([\\/])/iu, '$1app.asar.unpacked$2')) {
  if (/["$`]/u.test(runtime + script)) return {};
  const [file, electron] = [script, runtime].map(value => `'${value.replace(/\\/gu, '/').replace(/'/gu, "''")}'`);
  return guardSettings(`powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "& ${file} ${electron}; exit 0"`, 'Bash|PowerShell');
}
function providerArgs(provider, args, server, guardCommand = '', extra = {}) {
  // Utilities, nested providers and one-shot calls are not interactive panel peers.
  const utility = args.some(arg => ['--help', '-h', '--version', '-v', '-p', '--print'].includes(arg))
    || args.some(arg => ['exec', 'e', 'review', 'mcp', 'plugin', 'plugins', 'login', 'logout', 'app', 'app-server', 'agents', 'update', 'doctor', 'completion'].includes(arg));
  if (utility) return args;
  if (provider === 'claude') {
    const config = JSON.stringify({ mcpServers: { whitebox_panel: { type: 'stdio', ...server } } });
    const result = [...args], existing = result.indexOf('--mcp-config');
    if (existing >= 0) result.splice(existing + 1, 0, config);
    else { const separator = result.indexOf('--'); result.splice(separator < 0 ? result.length : separator, 0, '--mcp-config', config); }
    // The user's own --settings flag is kept as-is; global settings are never modified.
    // Whitebox's own is joined with the guard and `extra`, since Claude takes one --settings.
    const settings = result.indexOf('--settings');
    if (guardCommand && settings >= 0 && OWN_SETTINGS.includes(result[settings + 1])) result[settings + 1] = JSON.stringify({ ...JSON.parse(result[settings + 1]), ...extra, ...guardSettings(guardCommand) });
    else if (guardCommand && settings < 0) {
      const separator = result.indexOf('--');
      result.splice(separator < 0 ? result.length : separator, 0, '--settings', JSON.stringify({ ...extra, ...guardSettings(guardCommand) }));
    }
    return result;
  }
  // Codex ignores hooks passed with -c; its guard is in hooks.json (src/terminalGuardHookInstaller.js).
  const prefix = 'mcp_servers.whitebox_panel';
  return ['-c', `${prefix}.command=${JSON.stringify(server.command)}`, '-c', `${prefix}.args=${JSON.stringify(server.args)}`, '-c', `${prefix}.env=${'{'}${Object.entries(server.env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(',')}${'}'}`, ...args];
}
// The exact words this Claude was started with, for starting it again as it was
// (src/claudeLaunchArgs.js): the process list joins them with spaces. In
// Whitebox's own folder, for this user only, until Claude ends. Settings written
// out on the command line can hold a key, so LEFT_OUT stands for them; that word is
// never passed on as if the person had written it.
const LEFT_OUT = '{}';
// A wrapper (src/claudeWrappers.js) hands on Whitebox's own settings of a new chat
// joined with its own: told by the guard in them. What the wrapper adds it adds
// again at the next start, so only Whitebox's choices of that chat are kept.
function throughWrapper(args) {
  const at = args.indexOf('--settings');
  if (at < 0 || !String(args[at + 1]).includes(GUARD)) return args;
  let settings; try { settings = JSON.parse(args[at + 1]); } catch { return args; }
  const own = startSettings({ speed: settings.fastMode === true ? 'fast' : '', ultracode: settings.ultracode === true });
  return [...args.slice(0, at), ...(own ? ['--settings', own] : []), ...args.slice(at + 2)];
}
function rememberLaunch(directory, args) {
  const file = path.join(directory, `${process.pid}.launch.json`);
  const kept = throughWrapper(args).map(arg => OWN_SETTINGS.includes(arg) ? arg : arg.replace(/^(--[a-z-]+=)?\s*[{[][\s\S]*$/u, `$1${LEFT_OUT}`));
  try { fs.writeFileSync(file, JSON.stringify({ at: Date.now(), args: kept }), { mode: 0o600 }); } catch { return () => {}; }
  return () => { try { fs.rmSync(file, { force: true }); } catch { /* Removed at the app's next start. */ } };
}
async function main(provider, args, options = {}) {
  if (!['claude', 'codex'].includes(provider)) throw new Error('Unsupported provider');
  const env = { ...process.env, ...options.env };
  const executable = resolveProvider(provider, env, options.directory);
  let launchArgs = args, forgetLaunch = () => {};
  if (!env.WHITEBOX_PANEL_BRIDGE_ACTIVE) {
    try {
      const identity = await (options.control || control)(['identify']);
      env.WHITEBOX_SURFACE_ID = identity.surface_id;
      env.WHITEBOX_PANEL_BRIDGE_ACTIVE = '1';
      launchArgs = providerArgs(provider, args, { command: process.execPath, args: [path.join(__dirname, 'panel-mcp.js')], env: { ELECTRON_RUN_AS_NODE: '1', WHITEBOX_SURFACE_ID: identity.surface_id, WHITEBOX_PANEL_DIRECTORY: require('./panel-control').directory(env) } }, guardHookCommand(), provider === 'claude' ? earlierModelSettings(env) : {});
      if (provider === 'claude' && launchArgs !== args) forgetLaunch = rememberLaunch(require('./panel-control').directory(env), args);
    } catch { /* Outside a live Whitebox panel: preserve the original CLI behavior. */ }
  }
  delete env.ELECTRON_RUN_AS_NODE; delete env.WHITEBOX_SOURCE_LAUNCHER;
  const child = (options.spawn || spawn)(executable, launchArgs, { stdio: 'inherit', env });
  for (const signal of ['SIGTERM', 'SIGHUP']) process.once(signal, () => child.kill(signal));
  child.once('error', error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
  child.once('exit', (code, signal) => { forgetLaunch(); process.exitCode = code ?? (signal ? 128 : 1); });
  return child;
}
if (require.main === module) main(process.argv[2], process.argv.slice(3)).catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
module.exports = { install, workspaceOptions, createWorkspaceTerminal, resolveProvider, providerArgs, FAST_SETTINGS, LEFT_OUT, OWN_SETTINGS, startSettings, guardSettings, windowsGuardSettings, guardHookCommand, main };
