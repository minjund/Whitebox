'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { resolveAppIdentity } = require('../../src/appIdentity');
const { devUserData, leaveParentWhitebox, resolveSharedState } = require('../../src/appSharedState');
const { launchTerminalHost } = require('../../src/terminalHost');
const { parseConfig } = require('../../src/terminalHostDaemon');
const { UpdateManager } = require('../../src/updateManager');
const { TerminalManager } = require('../../src/terminalManager');

const projectRoot = path.resolve(__dirname, '../..');
const identities = {
  dev: resolveAppIdentity({ isPackaged: false, appRoot: '/checkout', fileSystem: { existsSync: file => file === path.resolve('/checkout/.git') } }),
  packaged: resolveAppIdentity({ isPackaged: true, appRoot: '/app', fileSystem: { existsSync: () => true } }),
  npm: resolveAppIdentity({ isPackaged: false, appRoot: '/npm', fileSystem: { existsSync: () => false } }),
};
const shared = (kind, env = {}, platform = 'darwin') => resolveSharedState(identities[kind], { env, platform, home: '/home/me', userDataPath: '/data/profile' });

function withFolder(run) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-shared-state-'));
  try { return run(folder); } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

function registerAppSharedStateTests({ test }) {
  test('설치된 앱과 npm 설치 앱의 공유 자원은 그대로다', () => {
    for (const kind of ['packaged', 'npm']) {
      const installed = { installsCliHooks: true, phonePort: 0, terminalHost: {}, launcherPrefix: '' };
      assert.deepEqual(shared(kind), { bridgeHome: '/home/me', ...installed });
      assert.deepEqual(shared(kind, { WHITEBOX_BRIDGE_HOME: '/a', LOADTOAGENT_BRIDGE_HOME: '/b' }), { bridgeHome: '/a', ...installed });
      assert.deepEqual(shared(kind, { LOADTOAGENT_BRIDGE_HOME: '/b' }), { bridgeHome: '/b', ...installed });
      const env = { WHITEBOX_SURFACE_ID: 'x', WHITEBOX_PANEL_DIRECTORY: '/p', PATH: '/home/me/.whitebox/bin:/bin' };
      const before = { ...env };
      leaveParentWhitebox(identities[kind], { env, home: '/home/me' });
      assert.deepEqual(env, before);
    }
  });

  test('개발 앱의 공유 자원은 자기 데이터 폴더에 두고 AI CLI 훅은 설치하지 않는다', () => {
    const dev = shared('dev');
    assert.equal(dev.bridgeHome, '/data/profile');
    assert.equal(dev.installsCliHooks, false);
    assert.equal(dev.phonePort, 7800);
    assert.deepEqual(dev.terminalHost, { launcherHome: '/data/profile', tmuxSocket: 'whitebox-dev' });
    const overridden = shared('dev', { WHITEBOX_BRIDGE_HOME: '/a' });
    assert.equal(overridden.bridgeHome, '/a');
    assert.equal(overridden.terminalHost.launcherHome, '/a');
    assert.match(shared('dev', {}, 'win32').launcherPrefix, /^set "WHITEBOX_BRIDGE_FILE=[^\r\n]+"\r\nset "WHITEBOX_PANEL_DIRECTORY=[^\r\n]+"\r\n$/);
  });

  test('개발 앱 프로필은 옛 프로필을 찾지 않아 이전과 보호 잠금이 생기지 않는다', () => {
    const appDataPath = '/data';
    const devPath = path.join(appDataPath, 'Whitebox Dev');
    assert.deepEqual(devUserData(identities.dev, { appDataPath, userDataPath: '/data/Whitebox' }), {
      path: devPath, currentPath: devPath, runtimePath: devPath, source: 'dev', legacyPath: '', errors: [],
    });
    assert.equal(devUserData(identities.dev, { appDataPath, userDataPath: '/tmp/run' }).path, '/tmp/run');
  });

  test('본 앱 터미널에서 띄운 개발 앱은 그 터미널 신원과 본 앱 실행기를 물려받지 않는다', () => {
    const env = { WHITEBOX_SURFACE_ID: 'x', WHITEBOX_PANEL_DIRECTORY: '/p', WHITEBOX_PANEL_BRIDGE_ACTIVE: '1', WHITEBOX_BRIDGE_HOME: '/keep',
      PATH: ['/home/me/.whitebox/bin', '/usr/bin', '/bin'].join(path.delimiter) };
    leaveParentWhitebox(identities.dev, { env, home: '/home/me' });
    assert.deepEqual(env, { WHITEBOX_BRIDGE_HOME: '/keep', PATH: ['/usr/bin', '/bin'].join(path.delimiter) });
  });

  test('명령창 연결 설정은 개발 앱에서만 달라진다', () => withFolder(folder => {
    const config = extra => {
      let args;
      launchTerminalHost({ script: 'host.js', storeFile: '/s', discoveryFile: path.join(folder, 'host.json'), bridgeHome: '/b', ...extra,
        spawnProcess: (_file, value) => { args = value; return { unref() {}, pid: 1 }; } });
      return { raw: JSON.parse(Buffer.from(args[2], 'base64').toString('utf8')), parsed: parseConfig(args) };
    };
    const installed = config(shared('packaged').terminalHost);
    assert.deepEqual(Object.keys(installed.raw), ['storeFile', 'discoveryFile', 'bridgeHome']);
    assert.deepEqual(Object.keys(installed.parsed), ['storeFile', 'discoveryFile', 'bridgeHome']);
    const dev = config(shared('dev').terminalHost).parsed;
    assert.equal(dev.launcherHome, path.resolve('/data/profile'));
    assert.equal(dev.tmuxSocket, 'whitebox-dev');
  }));

  test('터미널은 자기 앱의 실행기 폴더와 tmux 서버를 쓴다', () => {
    const start = options => {
      const spawned = [];
      const pty = { pid: 0, onData() {}, onExit() {}, kill() {}, write() {}, resize() {} };
      const manager = new TerminalManager({ ...options, platform: 'linux', managedTmuxRuntime: { available: () => true },
        ptyModule: { spawn: (file, args, spawnOptions) => { spawned.push({ file, args, env: spawnOptions.env }); return pty; } } });
      manager.create({ type: 'agent', provider: 'claude', cwd: os.tmpdir(), sessionBackend: 'managed-tmux' });
      return spawned[0];
    };
    // Windows names the variable Path.
    const firstPathEntry = env => env[Object.keys(env).find(key => key.toUpperCase() === 'PATH')].split(path.delimiter)[0];
    const installed = start({});
    assert.equal(installed.args[installed.args.indexOf('-L') + 1], 'whitebox');
    assert.equal(firstPathEntry(installed.env), path.join(os.homedir(), '.whitebox', 'bin'));
    const dev = start(shared('dev').terminalHost);
    assert.equal(dev.args[dev.args.indexOf('-L') + 1], 'whitebox-dev');
    assert.equal(firstPathEntry(dev.env), path.join(shared('dev').terminalHost.launcherHome, '.whitebox', 'bin'));
  });

  test('실행기 파일은 본 앱에서 그대로이고 개발 앱에서는 개발 앱으로만 연결된다', () => withFolder(folder => {
    if (process.platform === 'win32') return;
    const main = fs.readFileSync(path.join(projectRoot, 'main.js'), 'utf8');
    const source = ['shellQuote', 'writeBridgeLauncher', 'installBridgeLauncher']
      .map(name => main.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, 'm'))[0]).join('\n');
    const install = (kind, isPackaged) => {
      const home = path.join(folder, `${kind}'s home`);
      const guards = [];
      const state = resolveSharedState(identities[kind], { env: {}, home, userDataPath: home });
      const result = vm.runInNewContext(`${source}\ninstallBridgeLauncher();`, {
        app: { isPackaged }, fs, path, __dirname: '/app', bridgeHome: state.bridgeHome, SHARED_STATE: state,
        process: { platform: process.platform, execPath: '/bin/echo', resourcesPath: '/res' }, reportRecoverableError: (_name, error) => { throw error; },
        require: name => (name.endsWith('panel-provider') ? { install() {} } : { installCodexTerminalGuard: options => guards.push(options) }),
      });
      return { home, guards, text: fs.readFileSync(result.path, 'utf8'), path: result.path };
    };
    const packaged = install('packaged', true);
    assert.equal(packaged.text, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '/bin/echo' '/res/app.asar.unpacked/bin/whitebox.js' "$@"\n`);
    assert.equal(packaged.guards.length, 1);
    const npm = install('npm', false);
    assert.equal(npm.text, `#!/bin/sh\nWHITEBOX_SOURCE_LAUNCHER=1 ELECTRON_RUN_AS_NODE=1 exec '/bin/echo' '/app/bin/whitebox.js' "$@"\n`);
    assert.equal(npm.guards.length, 1);
    const dev = install('dev', false);
    assert.equal(dev.guards.length, 0, '개발 앱은 Codex 설정에 훅을 쓰지 않는다');
    const env = execFileSync('/bin/sh', ['-c', dev.text.replace("exec '/bin/echo'", 'exec env')
      .replace(/ '\/app\/bin\/whitebox\.js' "\$@"/, '')], { encoding: 'utf8' });
    assert.ok(env.includes(`WHITEBOX_BRIDGE_FILE=${path.join(dev.home, '.whitebox', 'bridge.json')}\n`), env);
    assert.ok(env.includes(`WHITEBOX_PANEL_DIRECTORY=${path.join(dev.home, 'terminal-collaboration')}\n`));
  }));

  // A Windows checkout may have CRLF line endings.
  const main = fs.readFileSync(path.join(projectRoot, 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  const updateSource = `${main.match(/^async function updateInstallPlan\(\) \{[\s\S]*?^\}/m)[0]}
    (async () => { let updateManager;
    ${main.slice(main.indexOf('  const installPlan = await updateInstallPlan();\n  let updateCurrentVersion'), main.indexOf("  updateManager.on('state', sendUpdateState);"))}
    return { installPlan, options: updateManager.options }; })()`;
  const planUpdate = (kind, installType) => {
    const searched = [];
    const result = vm.runInNewContext(updateSource, {
      APP_IDENTITY: identities[kind], app: { getVersion: () => '2.0.0' }, process: { platform: 'darwin', arch: 'arm64', execPath: '/run/Electron' },
      currentInstallType: () => installType, macAppBundlePath: file => (file ? '/Applications/Whitebox.app' : ''),
      findInstalledDesktopApp: async options => { searched.push(options); return '/Applications/Whitebox.app/Contents/MacOS/Whitebox'; },
      readDesktopAppVersion: async () => '1.9.0', UpdateManager: class { constructor(options) { this.options = options; } },
      reportRecoverableError: (_name, error) => { throw error; }, userFile: name => `/data/${name}`, updateInstallPromise: null, isQuitting: false,
      net: {}, shell: {}, verifyDownloadedInstaller: () => {}, ALLOW_UNSIGNED_WINDOWS_UPDATES: true, ALLOW_UNSIGNED_MAC_UPDATES: true,
    });
    return result.then(value => ({ ...value, searched }));
  };

  test('설치된 앱과 npm 설치 앱의 업데이트 계획과 UpdateManager 설정은 그대로다', async () => {
    for (const [kind, installType, currentVersion] of [['packaged', 'desktop', '2.0.0'], ['npm', 'npm', '1.9.0']]) {
      const { installPlan, options, searched } = await planUpdate(kind, installType);
      const appPath = '/Applications/Whitebox.app/Contents/MacOS/Whitebox';
      assert.deepEqual({ ...installPlan }, { sourceInstallType: installType, installType: 'desktop', installMode: 'automatic', appPath });
      assert.deepEqual(searched.map(item => ({ ...item })), [{ platform: 'darwin', installType, appPath: '/run/Electron' }]);
      const { isInstallBusy, fetch, shell, verifyInstaller, ...values } = options;
      assert.deepEqual(values, { currentVersion, platform: 'darwin', arch: 'arm64', installType, targetInstallType: 'desktop',
        installMode: 'automatic', currentVersionKnown: true, blockedReason: '', downloadsDir: '/data/updates' });
    }
  });

  test('개발 앱은 설치된 앱을 찾지 않고 확인·다운로드·설치가 모두 막힌다', async () => {
    const { installPlan, options, searched } = await planUpdate('dev', 'source');
    assert.equal(searched.length, 0);
    assert.deepEqual({ ...installPlan }, { sourceInstallType: 'source', installType: 'source', installMode: 'manual', appPath: '/run/Electron' });
    const calls = [];
    const updateManager = new UpdateManager({ ...options, fetch: async () => { calls.push('fetch'); throw new Error('network'); } });
    for (const surfaceError of [true, false]) assert.equal((await updateManager.check({ surfaceError })).blocked, true);
    await assert.rejects(updateManager.download(), /개발 앱은 업데이트하지 않습니다/);
    const installSource = main.match(/^async function performDownloadedUpdateInstall\([\s\S]*?^\}/m)[0];
    const sandbox = { updateManager, recordUpdateInstallEvent() {} };
    for (const name of ['updateInstallPlan', 'verifyDownloadedInstaller', 'preflightAutomaticUpdate', 'launchDownloadedUpdate']) sandbox[name] = () => { calls.push(name); };
    await assert.rejects(vm.runInNewContext(`${installSource}\nperformDownloadedUpdateInstall('x');`, sandbox), /개발 앱은 업데이트하지 않습니다/);
    assert.deepEqual(calls, []);
  });

  test('업데이트 재실행 요청은 개발 앱에서만 무시한다', () => {
    const start = main.indexOf('const pendingUpdateRelaunch =');
    const source = main.slice(start, main.indexOf('delete process.env[PROFILE_PATH_ENV]', start));
    const read = kind => vm.runInNewContext(`${source}\n({ request: pendingUpdateRelaunch, profile: pendingUpdateProfile });`, {
      APP_IDENTITY: identities[kind], PROFILE_PATH_ENV: 'P', process: { env: { P: '/data/Whitebox' } }, readUpdateRelaunchRequest: () => 'request',
    });
    for (const kind of ['packaged', 'npm']) assert.deepEqual({ ...read(kind) }, { request: 'request', profile: '/data/Whitebox' });
    assert.deepEqual({ ...read('dev') }, { request: null, profile: '' });
  });
}

module.exports = { registerAppSharedStateTests };
