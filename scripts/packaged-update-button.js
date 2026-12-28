'use strict';

// Test-side debugger driver. No test endpoint or updater override is shipped.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fixtureReleaseAssets, selectionDecoys, assertCompleteReleaseAssetSet } = require('./release-asset-contract');

// Whether a macOS process still runs a file this test owns. A process that is
// already exiting can answer signal 0 while lsof has no executable left to
// list: that is neither proof of ownership nor of a stranger, so look again
// until it is gone (false) or names its files. A named file that is not ours,
// or a process that never names one, is refused.
async function runsOwnedExecutable(pid, owns, {
  timeoutMs = 10000, pollMs = 100,
  alive = target => {
    try { process.kill(target, 0); return true; }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  },
  list = target => spawnSync('/usr/sbin/lsof', ['-a', '-p', String(target), '-d', 'txt', '-Fn'], { encoding: 'utf8' }),
} = {}) {
  const deadline = Date.now() + timeoutMs;
  while (alive(pid)) {
    const listed = list(pid);
    if (listed.error) throw listed.error;
    const files = String(listed.stdout || '').split('\n').filter(line => line.startsWith('n')).map(line => line.slice(1));
    if (files.some(owns)) return true;
    assert.equal(files.length, 0, `Refusing to stop an unrelated process ${pid}: ${files.join(', ')}`);
    assert(Date.now() < deadline, `Refusing to stop process ${pid}: lsof named no executable (${listed.status}) ${listed.stderr || ''}`);
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  return false;
}

async function openInspectedApp(executable, args, env) {
  env = { ...env };
  delete env.WHITEBOX_DEMO_CAPTURE;
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(executable, ['--inspect=127.0.0.1:0', ...args], {
    env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Packaged app debugger did not start: ' + stderr)), 30000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.stderr.on('data', chunk => {
      stderr = (stderr + chunk).slice(-20000);
      const match = stderr.match(/ws:\/\/127\.0\.0\.1:\d+\/[^\s]+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Packaged app exited: ' + code + ' ' + stderr)); });
  });
  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.error || message.result?.exceptionDetails) request.reject(new Error(JSON.stringify(message) + '\nExpression: ' + request.expression));
    else request.resolve(message.result?.result?.value);
  });
  const evaluate = (expression, { awaitPromise = true } = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Debugger evaluation timed out')); }, 30000);
    pending.set(id, { resolve, reject, timer, expression });
    // Inspector awaitPromise holds only a weak reference. Keep executeJavaScript
    // promises alive in the main context until the next sequential evaluation.
    const retainedExpression = awaitPromise
      ? `globalThis.__whiteboxPackagedEvaluation = Promise.resolve((0, eval)(${JSON.stringify(expression)}))`
      : expression;
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: retainedExpression, awaitPromise, returnByValue: true } }));
  });
  const driver = { child, evaluate, close: () => socket.close(), diagnostics: () => stderr };
  try {
    await waitForPackagedRenderer(driver);
    return driver;
  } catch (error) {
    socket.close();
    child.kill();
    throw error;
  }
}

async function waitForPackagedRenderer(driver, { timeoutMs = 60000, pollMs = 200 } = {}) {
  const deadline = Date.now() + timeoutMs;
  // Electron replaces its bootstrap V8 context. A read-only synchronous probe
  // must not create an Inspector promise in that temporary context. Only an
  // actual application window satisfies readiness; transport errors fail.
  // Inspector can interrupt a module while Electron's lazy exports are still
  // initializing. Do not require those exports until the main module finished.
  while (!await driver.evaluate(`Boolean(typeof process !== 'undefined' && process.mainModule?.loaded && process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/renderer/index.html')))`, { awaitPromise: false })) {
    if (Date.now() >= deadline) throw new Error('Packaged renderer did not open');
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
}

async function clickPackagedUpdate(driver, installer, version, options = {}) {
  const { evaluate } = driver;
  const sourceVersion = options.currentVersion || version;
  const sameVersionReinstall = sourceVersion === version;
  let terminalPid = 0;
  const bytes = fs.readFileSync(installer);
  const name = path.basename(installer);
  const asset = { name, size: bytes.length, digest: 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex'),
    state: 'uploaded', browser_download_url: `https://github.com/minjund/Whitebox/releases/download/v${version}/${name}` };
  const windowsSetup = /^Whitebox-(?:Manual-)?Setup-/.test(name);
  const completeAssets = fixtureReleaseAssets(version).map(item => (
    item.name === name || (windowsSetup && /^Whitebox-(?:Manual-)?Setup-/.test(item.name))
      ? { ...item, size: asset.size, digest: asset.digest }
      : item
  ));
  assertCompleteReleaseAssetSet(completeAssets, version);
  const release = { tag_name: 'v' + version, draft: false, prerelease: false,
    html_url: `https://github.com/minjund/Whitebox/releases/tag/v${version}`,
    assets: [
      { ...asset, state: 'new' },
      { ...asset, browser_download_url: `https://example.com/${name}` },
      ...selectionDecoys(version),
      ...completeAssets,
    ] };
  const deadline = Date.now() + 60000;
  await waitForPackagedRenderer(driver);
  // Replace only the external HTTP boundary. Production release selection,
  // streaming download, hash verification, IPC, workload shutdown and helpers run.
  await evaluate(`(() => {
    const req = process.mainModule.require.bind(process.mainModule);
    const originalFetch = globalThis.fetch;
    const asset = ${JSON.stringify(asset)};
    globalThis.fetch = async (url, init) => {
      if (String(url) === 'https://api.github.com/repos/minjund/Whitebox/releases/latest') return new Response(JSON.stringify(${JSON.stringify(release)}), {headers:{'content-type':'application/json'}});
      if (String(url) === asset.browser_download_url) return new Response(req('node:stream').Readable.toWeb(req('node:fs').createReadStream(${JSON.stringify(installer)})), {headers:{'content-length':String(asset.size)}});
      return originalFetch(url, init);
    };
    const Manager = req('./src/updateManager').UpdateManager;
    const check = Manager.prototype.check;
    Manager.prototype.check = async function(...args) {
      // A startup check may already be using the live release channel. Let it
      // finish before the explicit button check uses the candidate fixture.
      if (this.checkPromise) await this.checkPromise;
      // Only candidate self-reinstallation needs an available-version fixture.
      // An immutable old client's own version comparison must run unchanged.
      if (${JSON.stringify(sameVersionReinstall)}) this.currentVersion = '0.0.0';
      else if (this.currentVersion !== ${JSON.stringify(sourceVersion)}) throw new Error('Frozen updater current version changed');
      this.fetch = globalThis.fetch;
      return check.apply(this,args);
    };
    return true;
  })()`);
  const renderer = code => evaluate(`process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/renderer/index.html')).webContents.executeJavaScript(${JSON.stringify(code)},true)`);
  const workspace = await renderer(`document.documentElement.dataset.workspace === 'terminal'`);
  const controls = workspace ? {
    version: '#wbVersion', settings: '[data-action="settings"]',
    check: '[data-action="update-check"]', install: '[data-action="update-install"]', error: '#wbUpdateError',
  } : {
    version: '#currentVersion', settings: '#sidebarSettingsBtn',
    check: '#checkUpdateBtn', install: '#installUpdateBtn', error: '#updateError',
  };
  const select = name => `document.querySelector(${JSON.stringify(controls[name])})`;
  const installAvailable = `${select('install')} && !${select('install')}.hidden && !${select('install')}.classList.contains('hidden') && !${select('install')}.disabled`;
  while (!await renderer(`${workspace ? 'Boolean(window.WhiteboxWorkspace) && ' : ''}${select('version')}?.textContent.trim().replace(/^v/, '') === ${JSON.stringify(options.currentVersion || version)}`)) {
    if (Date.now() >= deadline) throw new Error('Packaged renderer bootstrap did not finish');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  // A first run that starts in chat opens no shell by itself; open one the way
  // its own button does, so there is a real session to preserve. The workspace
  // is published only after its startup terminal exists, so an older version,
  // or terminal mode, always has one here and is left alone.
  if (workspace && await renderer(`(() => { const state = WhiteboxWorkspace.getState(); return state.viewMode === 'chat' && !state.activeId; })()`)) {
    while (await renderer('WhiteboxWorkspace.getState().busy')) {
      if (Date.now() >= deadline) throw new Error('Chat-first workspace stayed busy before the update check');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    await renderer('WhiteboxWorkspace.createTerminal().then(() => true)');
    while (!await renderer('Boolean(WhiteboxWorkspace.getState().activeId)')) {
      if (Date.now() >= deadline) throw new Error('Chat-first workspace did not open the shell for the update check');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    console.log('PASS chat-first profile opened one shell for the packaged update check');
  }
  await renderer(`(${select('settings')}.click(), true)`);
  // Native .click() is ignored while the startup check disables this button.
  // Wait for the same enabled state a person needs, then click exactly once.
  while (!await renderer(`!${select('check')}.disabled`)) {
    if (Date.now() >= deadline) throw new Error('Startup update check did not settle: ' + await renderer(`${select('error')}.textContent`));
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  await renderer(`(${select('check')}.click(), true)`);
  while (!await renderer(installAvailable)) {
    if (Date.now() >= deadline) throw new Error('Packaged update button did not become available: ' + await renderer(`JSON.stringify({error:${select('error')}.textContent,checkDisabled:${select('check')}.disabled})`));
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (options.beforeClick) await options.beforeClick({ evaluate, renderer });
  if (options.holdIncompleteHookRequest !== false) {
    await evaluate(`(async () => {
      const req=process.mainModule.require.bind(process.mainModule);
      const identity=JSON.parse(req('fs').readFileSync(req('path').join(req('electron').app.getPath('userData'),'attention-hook-runtime.json'),'utf8'));
      const socket=req('net').createConnection(identity.port, identity.host);
      globalThis.__whiteboxIncompleteHookSocket=socket;
      socket.on('error',()=>{});
      await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
      socket.write('POST '+identity.path+' HTTP/1.1\\r\\nHost: 127.0.0.1\\r\\nContent-Length: 100\\r\\n\\r\\n{');
      await new Promise(resolve=>setTimeout(resolve,100));
      if(socket.destroyed) throw new Error('Incomplete-hook fixture closed before the update');
      return true;
    })()`);
    console.log('PASS incomplete hook request held open before actual packaged update');
  }
  if (options.retryAfterFailure) {
    await evaluate(`(() => {
      const Manager = process.mainModule.require('./src/updateManager').UpdateManager;
      const download = Manager.prototype.download;
      Manager.prototype.download = async function(...args) {
        Manager.prototype.download = download;
        throw new Error('update-button-fixture: download preparation failure');
      };
      return true;
    })()`);
    await renderer(`(${select('install')}.click(), true)`);
    const retryDeadline = Date.now() + 90000;
    while (!await renderer(`${select('error')}.textContent.includes('update-button-fixture') && !${select('install')}.disabled`)) {
      if (Date.now() >= retryDeadline) throw new Error('Failed install did not expose a persistent error and retry button: ' + driver.diagnostics());
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    await new Promise(resolve => setTimeout(resolve, 3600));
    assert.equal(await renderer(`${select('error')}.textContent.includes('update-button-fixture')`), true);
    console.log('PASS packaged button failure remains visible after toast expiry; retry enabled');
  }
  let terminalIdForPreservation = '';
  let terminalCreationIdForPreservation = '';
  if (options.preserveTerminal === true) {
    assert.equal(options.retryAfterFailure, true, 'Preservation must first exercise a failed preparation');
    const type = await evaluate(`process.platform === 'win32' ? 'cmd' : 'shell'`);
    const cwd = await evaluate(`process.mainModule.require('electron').app.getPath('userData')`);
    // 2.0 already opens a real shell in this fresh profile. Preserve that
    // visible session instead of creating an untracked second test workload.
    let terminal = workspace
      ? await renderer('window.whitebox.terminalGet(WhiteboxWorkspace.getState().activeId)')
      : await renderer(`window.whitebox.terminalCreate(${JSON.stringify({ type, cwd })})`);
    const pidDeadline = Date.now() + 10000;
    while (!Number.isSafeInteger(Number(terminal.pid)) || Number(terminal.pid) <= 0) {
      if (Date.now() >= pidDeadline) throw new Error('Packaged preserved PTY PID was not ready');
      await new Promise(resolve => setTimeout(resolve, 100));
      terminal = await renderer(`window.whitebox.terminalGet(${JSON.stringify(terminal.id)})`);
    }
    terminalPid = Number(terminal.pid);
    terminalIdForPreservation = terminal.id;
    terminalCreationIdForPreservation = terminal.creationId;
    assert(Number.isSafeInteger(terminalPid) && terminalPid > 0, 'Packaged update requires a live preserved PTY');
  }
  const hostIdentity = options.preserveTerminal ? await evaluate(`(() => {
    const req = process.mainModule.require.bind(process.mainModule);
    const discoveryFile = req('path').join(req('electron').app.getPath('userData'), 'terminal-host.json');
    const hostPid = JSON.parse(req('fs').readFileSync(discoveryFile, 'utf8')).pid;
    return { discoveryFile, hostPid };
  })()`) : null;
  if (workspace && (sameVersionReinstall || ['2.0.19', '2.0.20'].includes(sourceVersion))) {
    // The host can return the spawned PID before its renderer projection has
    // observed it. Require that same original live session before seeding the
    // saved-profile input; a missing/replaced session never counts as ready.
    const projectionDeadline = Math.min(deadline, Date.now() + 10000);
    while (true) {
      const session = await renderer(`(() => { const state=WhiteboxWorkspace.getState(); return state.sessions.find(item => item.id===state.activeId) || null; })()`);
      if (terminalIdForPreservation && session && (session.id !== terminalIdForPreservation || session.creationId !== terminalCreationIdForPreservation)) throw new Error('Preserved PTY identity changed before retained-review input');
      if (session?.creationId && session.pid > 0 && (!terminalPid || session.pid === terminalPid)) break;
      if (Date.now() >= projectionDeadline) throw new Error('Retained-review renderer did not observe the original live PTY: ' + JSON.stringify(session));
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const retained = await renderer(`(() => {
      try {
      const state = WhiteboxWorkspace.getState();
      const session = state.sessions.find(item => item.id === state.activeId);
      if (!session || !session.creationId || !(session.pid > 0)) throw new Error('Retained-review fixture requires the original live PTY');
      const task = { taskId:'packaged-recorded-request', request:'PACKAGED_RETAINED_RECORD_REQUEST',
        actual:'PACKAGED_RETAINED_RECORD_OUTPUT', recordOnly:true, analysisDepth:'record', lifecycle:'completed',
        observedAt:new Date().toISOString() };
      const key = 'whitebox:workspace:v2', original = Storage.prototype.setItem;
      // Keep this profile input intact through the source's final UI saves.
      // The installed app.asar and its updater remain the official bytes.
      Storage.prototype.setItem = function(name, value) {
        if (name === key) {
          const saved = JSON.parse(value);
          saved.autoReview = false;
          saved.reviewHistory = (saved.reviewHistory || []).filter(item => item.id !== session.id);
          saved.reviewHistory.push({ id:session.id, creationId:session.creationId, pid:session.pid,
            provider:'codex', result:{ tasks:[task], observedAt:task.observedAt } });
          value = JSON.stringify(saved);
        }
        return original.call(this, name, value);
      };
      localStorage.setItem(key, localStorage.getItem(key));
      const stored = JSON.parse(localStorage.getItem(key)).reviewHistory.find(item => item.id === session.id);
      if (!stored || stored.result.tasks[0].analysisId !== undefined) throw new Error('Retained-review fixture was not persisted');
      return {id:session.id, creationId:session.creationId, pid:session.pid};
      } catch (error) { return {fixtureError:String(error?.stack || error)}; }
    })()`);
    assert(!retained?.fixtureError, 'Retained-review profile input failed: ' + retained?.fixtureError);
    console.log('PASS packaged source profile retains a recorded task without analysisId: ' + JSON.stringify(retained));
  }
  await renderer(`(${select('install')}.click(), true)`);
  return { renderer, asset, terminalPid, terminalId: terminalIdForPreservation, hostIdentity };
}

module.exports = { openInspectedApp, clickPackagedUpdate, runsOwnedExecutable, waitForPackagedRenderer };
