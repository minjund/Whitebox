'use strict';

// Runs the development app next to a stand-in for the installed app (this tree
// copied without .git) under one temporary home, and checks that neither
// touches the other's data, locks, launchers, CLI hooks or terminals.
//
//   node scripts/dev-app-isolation-check.js                    data folders forced with --user-data-dir
//   node scripts/dev-app-isolation-check.js --default-folders  each app picks its own folder
//
// The user's real home is never used: a probe first proves that Electron
// resolves its data folder inside the temporary home. Windows stay invisible.

const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');

// ---- loaded into both apps with `electron -r`: hides windows, answers the runner
function insideApp() {
  const { app, BrowserWindow, Notification } = require('electron');
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  const quiet = win => { win.setOpacity(0); win.setIgnoreMouseEvents(true); win.setFocusable(false); };
  const showInactive = BrowserWindow.prototype.showInactive;
  BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = function show() { quiet(this); return showInactive.call(this); };
  BrowserWindow.prototype.focus = function focus() {};
  app.focus = () => {};
  Notification.prototype.show = function show() {};
  const page = () => BrowserWindow.getAllWindows().find(win => /renderer\/index\.html$/.test(win.webContents.getURL()));
  const operations = {
    state: () => ({ name: app.getName(), userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), lock: app.hasSingleInstanceLock(), ready: Boolean(page() && !page().webContents.isLoading()) }),
    renderer: source => page().webContents.executeJavaScript(source),
    quit: () => { setImmediate(() => app.quit()); },
  };
  process.on('message', async ({ id, operation, value }) => {
    try { process.send({ id, result: await operations[operation](value) }); } catch (error) { process.send({ id, error: String(error?.stack || error) }); }
  });
}

if (process.versions.electron && process.env.WHITEBOX_ISOLATION_CHECK === '1') insideApp();
else main().catch(error => { console.error(error); process.exitCode = 1; });

async function main() {
  const assert = require('assert/strict');
  const crypto = require('crypto');
  const { spawn, execFileSync } = require('child_process');
  if (process.platform !== 'darwin') { console.log('SKIP: this check launches the apps on macOS only'); return; }
  const electron = require('electron');
  const forced = !process.argv.includes('--default-folders');
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const alias = fs.mkdtempSync('/tmp/wbi-');
  const temporary = fs.realpathSync(alias);
  const home = path.join(temporary, 'home');
  const appData = path.join(home, 'Library', 'Application Support');
  const folders = { main: path.join(appData, 'Whitebox'), dev: path.join(appData, 'Whitebox Dev') };
  const standIn = path.join(temporary, 'installed');
  for (const folder of [appData, path.join(home, '.claude'), path.join(home, '.codex'), path.join(temporary, 't'), standIn]) fs.mkdirSync(folder, { recursive: true });
  const launchers = path.join(home, '.whitebox', 'bin');
  const env = {
    HOME: home, CFFIXED_USER_HOME: home, TMPDIR: `${path.join(temporary, 't')}/`, USER: os.userInfo().username, LOGNAME: os.userInfo().username,
    SHELL: '/bin/zsh', LANG: 'ko_KR.UTF-8', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', WHITEBOX_PHONE_WEB_HOST: '127.0.0.1', WHITEBOX_ISOLATION_CHECK: '1',
  };
  const children = [];
  const passed = label => console.log(`PASS ${label}`);

  function launch(appRoot, extraEnv = {}) {
    const child = spawn(electron, ['-r', __filename, appRoot, '--use-mock-keychain', ...(forced ? [`--user-data-dir=${folders.main}`] : [])],
      { env: { ...env, ...extraEnv }, cwd: temporary, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.log = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.log = `${child.log}${chunk}`.slice(-8000); });
    child.exited = new Promise(resolve => child.once('exit', code => { child.done = true; resolve(code); }));
    let sequence = 0;
    child.ask = (operation, value) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const settle = (fn, result) => { clearTimeout(timer); child.off('message', listen); fn(result); };
      const listen = message => { if (message.id === id) settle(message.error ? reject : resolve, message.error ? new Error(message.error) : message.result); };
      const timer = setTimeout(() => settle(reject, new Error(`${operation} timed out\n${child.log}`)), 10_000);
      child.on('message', listen);
      child.send({ id, operation, value });
    });
    children.push(child);
    return child;
  }
  async function until(label, check, child, timeout = 25_000) {
    const deadline = Date.now() + timeout;
    let last;
    while (Date.now() < deadline) {
      if (child?.done) throw new Error(`${label}: the app exited early\n${child.log}`);
      try { const value = await check(); if (value) return value; } catch (error) { last = error; }
      await pause(150);
    }
    throw new Error(`Timed out: ${label}${last ? `\n${last.message}` : ''}\n${child?.log || ''}`);
  }
  const real = file => fs.realpathSync(file);
  const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const files = folder => (fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, withFileTypes: true }) : [])
    .filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
  // Everything of the installed app that the dev app could collide with.
  const installedState = () => Object.fromEntries([
    ...files(path.join(home, '.whitebox')), ...files(path.join(home, '.claude')), ...files(path.join(home, '.codex')),
    ...['terminal-host.json', 'attention-hook-runtime.json', 'phone-web.json', 'terminal-collaboration/control.json'].map(name => path.join(folders.main, name)),
  ].map(file => [path.relative(home, file), crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
  const ready = child => until('window', async () => { const state = await child.ask('state'); return state.ready && state; }, child);
  const hostPid = folder => readJson(path.join(folder, 'terminal-host.json')).pid;
  // Runs a command in a new terminal of the app and returns what it wrote.
  async function inTerminal(child, name, command) {
    const output = path.join(temporary, name);
    const id = await child.ask('renderer', `window.whitebox.terminalCreate({ type: 'shell', cwd: ${JSON.stringify(home)}, title: 'check' }).then(session => session.id)`);
    await pause(1200);
    await child.ask('renderer', `window.whitebox.terminalWrite(${JSON.stringify(id)}, ${JSON.stringify(`${command} > '${output}.tmp'; mv '${output}.tmp' '${output}'\r`)}, { deliveryId: crypto.randomUUID() })`);
    await until(`terminal output ${name}`, () => fs.existsSync(output), child);
    return fs.readFileSync(output, 'utf8');
  }
  const phonePort = async child => (await child.ask('renderer', 'window.whitebox.setPhoneEnabled(true)')).port;

  try {
    // 1. Nothing starts unless Electron itself stays inside the temporary home.
    const probe = path.join(temporary, 'probe');
    fs.mkdirSync(probe);
    fs.writeFileSync(path.join(probe, 'package.json'), '{"name":"whitebox-isolation-probe","main":"main.js"}');
    fs.writeFileSync(path.join(probe, 'main.js'), "const { app } = require('electron'); process.stdout.write(`APPDATA=${app.getPath('appData')}\\n`); app.exit(0);");
    const resolved = execFileSync(electron, [probe], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 }).match(/^APPDATA=(.*)$/m)?.[1];
    assert.equal(fs.realpathSync(resolved || '/'), appData, 'Electron would use a folder outside the temporary home; stopping before any app starts');
    passed(`Electron stays in the temporary home (${appData})`);

    const skipped = new Set(['.git', 'node_modules', 'output', 'release', '.planning']);
    for (const name of fs.readdirSync(root)) if (!skipped.has(name)) fs.cpSync(path.join(root, name), path.join(standIn, name), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules')), path.join(standIn, 'node_modules'));

    // 2. Without --user-data-dir: the dev app alone, before any installed app exists.
    if (!forced) {
      const alone = launch(root);
      await ready(alone);
      await until('dev bridge', () => fs.existsSync(path.join(folders.dev, '.whitebox', 'bridge.json')), alone);
      await alone.ask('quit');
      await Promise.race([alone.exited, pause(15_000)]);
      assert.ok(alone.done, 'the dev app did not quit');
      const created = fs.readdirSync(appData).sort();
      console.log(`LIST ${appData}: ${JSON.stringify(created)}`);
      assert.deepEqual(created, ['Whitebox Dev']);
      assert.deepEqual([...files(path.join(home, '.claude')), ...files(path.join(home, '.codex'))], []);
      assert.equal(fs.existsSync(path.join(home, '.whitebox')), false);
      passed('the dev app alone creates only its own data folder; no ~/.whitebox, Claude or Codex settings');
    }

    // The installed app's stand-in, fully started.
    const installed = launch(standIn);
    const installedInfo = await ready(installed);
    assert.deepEqual([installedInfo.name, real(installedInfo.userData), installedInfo.lock], ['Whitebox', folders.main, true]);
    await until('installed app hooks, bridge and launchers', () => files(path.join(home, '.whitebox')).length >= 4
      && fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8').includes('/whitebox/attention/')
      && fs.readFileSync(path.join(home, '.codex', 'hooks.json'), 'utf8').includes('--whitebox-terminal-guard'), installed);
    const installedPort = await phonePort(installed);
    await inTerminal(installed, 'installed-env', 'env');
    let before = installedState();
    await until('settled files', async () => { await pause(1000); const next = installedState(); const same = JSON.stringify(next) === JSON.stringify(before); before = next; return same; }, installed);

    // 3. The dev app, started as if from a terminal of the installed app.
    // The leftover update request points at the installed app's folder.
    const token = 'a'.repeat(48);
    const readyFile = path.join(folders.main, 'updates', `install-renderer-ready-${token}.json`);
    fs.mkdirSync(path.dirname(readyFile), { recursive: true });
    const dev = launch(root, { WHITEBOX_UPDATE_READY_PATH: readyFile, WHITEBOX_UPDATE_READY_TOKEN: token, WHITEBOX_UPDATE_PROFILE_PATH: folders.main, PATH: `${launchers}:${env.PATH}`, WHITEBOX_SURFACE_ID: 'parent-surface', WHITEBOX_PANEL_BRIDGE_ACTIVE: '1', WHITEBOX_PANEL_DIRECTORY: path.join(folders.main, 'terminal-collaboration') });
    const devInfo = await ready(dev);
    assert.deepEqual([devInfo.name, real(devInfo.userData), real(devInfo.sessionData), devInfo.lock], ['Whitebox Dev', folders.dev, folders.dev, true]);
    assert.equal((await installed.ask('state')).lock, true);
    passed(`both run and hold their own lock: ${folders.main} | ${folders.dev}${forced ? ' (dev was started with --user-data-dir set to the installed folder)' : ' (no --user-data-dir)'}`);

    const devBridge = path.join(folders.dev, '.whitebox', 'bridge.json');
    await until('dev bridge and launchers', () => fs.existsSync(devBridge) && fs.existsSync(path.join(folders.dev, '.whitebox', 'bin', 'claude')), dev);
    const hosts = { installed: hostPid(folders.main), dev: hostPid(folders.dev) };
    assert.notEqual(hosts.installed, hosts.dev);
    assert.equal(readJson(devBridge).pid, hosts.dev);
    assert.equal(readJson(path.join(home, '.whitebox', 'bridge.json')).pid, hosts.installed);
    passed(`separate terminal hosts and bridge files (pid ${hosts.installed} | ${hosts.dev})`);

    // macOS reports the same folder as /tmp or /private/tmp.
    const terminalEnv = (await inTerminal(dev, 'dev-env', 'env')).replaceAll(temporary, alias).replaceAll(alias, temporary);
    const value = key => terminalEnv.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1] || '';
    assert.equal(value('PATH').split(':')[0], path.join(folders.dev, '.whitebox', 'bin'));
    assert.equal(value('PATH').split(':').includes(launchers), false, value('PATH'));
    assert.equal(value('WHITEBOX_PANEL_DIRECTORY'), path.join(folders.dev, 'terminal-collaboration'));
    assert.notEqual(value('WHITEBOX_SURFACE_ID'), 'parent-surface');
    assert.equal(value('WHITEBOX_PANEL_BRIDGE_ACTIVE'), '');
    passed('a dev terminal uses only the dev launchers and panel');

    const bootstrap = await until('dev runtime', async () => { const result = await dev.ask('renderer', 'window.whitebox.bootstrap()'); return result.update && result; }, dev);
    assert.equal(bootstrap.update.blocked, true);
    assert.equal(bootstrap.attentionPopups.hookStatus, 'warning');
    const update = await dev.ask('renderer', `(async () => ({ check: await window.whitebox.checkForUpdate(),
      install: await window.whitebox.installDownloadedUpdate().then(() => 'installed', error => error.message) }))()`);
    assert.deepEqual([update.check.status, update.check.checkedAt, update.check.downloadedPath], ['error', '', '']);
    assert.match(update.install, /개발 앱은 업데이트하지 않습니다/);
    assert.equal(fs.existsSync(readyFile), false);
    const hookServer = folder => readJson(path.join(folder, 'attention-hook-runtime.json'));
    assert.notEqual(hookServer(folders.main).port, hookServer(folders.dev).port);
    assert.ok(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8').includes(hookServer(folders.main).url));
    passed(`separate hook servers (port ${hookServer(folders.main).port} | ${hookServer(folders.dev).port}); Claude settings point at the installed app`);
    const devPort = await phonePort(dev);
    assert.ok(installedPort >= 7790 && installedPort <= 7799 && devPort >= 7800, `${installedPort} | ${devPort}`);
    passed(`updates are off in the dev app, also when asked from the UI, and a leftover relaunch request is ignored; phone page ports ${installedPort} | ${devPort}`);

    // 4. A second copy of either app gives way to its own first one only.
    const seconds = [launch(root), launch(standIn)];
    const codes = await Promise.race([Promise.all(seconds.map(child => child.exited)), pause(20_000).then(() => null)]);
    assert.ok(codes, 'a second instance kept running');
    assert.ok(!dev.done && !installed.done);
    passed('a second dev app and a second installed app both quit; the first ones stay');

    assert.deepEqual(installedState(), before, 'the running dev app changed files of the installed app');
    await dev.ask('quit');
    await Promise.race([dev.exited, pause(15_000)]);
    assert.ok(dev.done, 'the dev app did not quit');
    assert.deepEqual(installedState(), before, 'quitting the dev app changed files of the installed app');
    assert.ok(!installed.done && alive(hosts.installed));
    assert.match(await inTerminal(installed, 'installed-after', 'echo still-working'), /still-working/);
    passed(`${Object.keys(before).length} files of the installed app are byte-identical during and after the dev run (launchers, bridge, Claude and Codex settings, terminal host, hook server, panel); its terminals still work`);
    assert.deepEqual(['phone-web.json'].filter(name => !fs.existsSync(path.join(folders.dev, name))), []);
    assert.deepEqual(fs.readdirSync(appData).filter(name => !['Whitebox', 'Whitebox Dev'].includes(name)), []);
    console.log('PASS dev app isolation');
  } finally {
    // Only processes this check started: the apps, and hosts recorded under the temporary home.
    const hostPids = Object.values(folders).flatMap(folder => { try { return [hostPid(folder)]; } catch { return []; } });
    for (const child of children) if (!child.done) child.kill('SIGTERM');
    await Promise.race([Promise.all(children.map(child => child.exited)), pause(8_000)]);
    for (const child of children) if (!child.done) child.kill('SIGKILL');
    for (const pid of hostPids) if (alive(pid)) process.kill(pid, 'SIGTERM');
    for (let attempt = 0; attempt < 50 && hostPids.some(alive); attempt += 1) await pause(100);
    const left = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n').filter(line => line.includes(temporary));
    if (left.length || hostPids.some(alive)) { console.error(`Left running:\n${left.join('\n')}`); process.exitCode = 1; } else {
      try { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (error) { console.error(`Could not remove ${temporary}: ${error.message}`); }
    }
  }
}
