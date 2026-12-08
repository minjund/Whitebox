'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { TerminalHostServer, TerminalHostClient, verifyHostDiscovery } = require('../../src/terminalHost');
const { BridgeServer } = require('../../src/bridgeServer');
const { recoverMissingEndpoint, closeRetiredServers } = require('../../src/unixEndpoint');

// Unix socket paths are limited to ~104 bytes: keep fixtures short.
const shortDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ep-'));
const connects = endpoint => new Promise(resolve => {
  const socket = net.createConnection(endpoint);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', error => resolve(error.code));
});

function registerUnixEndpointRecoverTests({ test }) {
  test('a terminal host whose socket file was deleted listens again and keeps its open connection', async () => {
    if (process.platform === 'win32') return;
    const dir = shortDir();
    const manager = new EventEmitter();
    manager.list = () => [{ id: 'kept', status: 'running', type: 'agent' }];
    const host = new TerminalHostServer({ manager, discoveryFile: path.join(dir, 'terminal-host.json'), idleShutdownMs: 60_000 });
    let client = null;
    try {
      await host.start();
      client = new TerminalHostClient({ discoveryFile: host.discoveryFile, connectTimeoutMs: 1_500 });
      await client.connect();
      fs.unlinkSync(host.endpoint);
      // The reported failure: every new connection fails while the host lives.
      assert.equal(await connects(host.endpoint), 'ENOENT');
      assert.equal(await host.ensureEndpoint(), true);
      assert.equal(await host.ensureEndpoint(), false, 'nothing to do while the file is there');
      assert.deepEqual((await verifyHostDiscovery(JSON.parse(fs.readFileSync(host.discoveryFile, 'utf8')))).sessions.map(item => item.id), ['kept'],
        'a new app connection reaches the same host through the same discovery');
      assert.deepEqual((await client.listFresh()).map(item => item.id), ['kept'], 'the open connection keeps working');
    } finally {
      client?.dispose();
      host.dispose();
    }
    assert.equal(fs.existsSync(host.endpoint), false);
    assert.deepEqual(host.retiredServers, []);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the outside-terminal bridge also puts back a deleted socket file', async () => {
    if (process.platform === 'win32') return;
    const dir = shortDir();
    const terminalManager = new EventEmitter();
    const bridge = new BridgeServer({ terminalManager, home: dir, legacyDiscovery: false });
    try {
      await bridge.start();
      fs.unlinkSync(bridge.endpoint);
      assert.equal(await connects(bridge.endpoint), 'ENOENT');
      assert.equal(await bridge.ensureEndpoint(), true);
      assert.equal(await connects(bridge.endpoint), true);
    } finally {
      bridge.dispose();
    }
    assert.equal(fs.existsSync(bridge.endpoint), false);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('the panel control socket (phone list, whitebox tools) is put back and stays gone after close', async () => {
    if (process.platform === 'win32') return;
    const { TerminalPanelControl } = require('../../src/terminalPanelControl');
    const dir = shortDir();
    const owner = { directory: dir, groups: new Map(), write: (file, value) => fs.writeFileSync(file, JSON.stringify(value)), serialize: work => work() };
    const control = new TerminalPanelControl(owner);
    const ask = () => new Promise(resolve => {
      const socket = net.createConnection(control.endpoint);
      let text = '';
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(JSON.stringify({ id: 1, token: control.token, method: 'nope', params: {} }) + '\n'));
      socket.on('data', chunk => { text += chunk; });
      socket.on('end', () => resolve(JSON.parse(text)));
      socket.on('error', error => resolve(error.code));
    });
    await control.start();
    assert.ok(control.endpointWatch, 'the app checks its socket file');
    fs.unlinkSync(control.endpoint);
    assert.equal(await ask(), 'ENOENT');
    assert.equal(await recoverMissingEndpoint(control, { label: 'panel-control' }), true);
    assert.equal((fs.statSync(control.endpoint).mode & 0o777).toString(8), '600');
    const answer = await ask();
    assert.equal(answer.id, 1, 'requests are answered again');
    assert.notEqual(answer.error, 'Panel control authentication failed');
    await control.close();
    assert.equal(control.endpointWatch, null);
    assert.equal(fs.existsSync(control.endpoint), false);
    assert.equal(await recoverMissingEndpoint(control, { label: 'panel-control' }), false, 'a closed control is not put back');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('socket recovery never closes the old listener (Node would unlink the new file) and stops once disposed', async () => {
    if (process.platform === 'win32') return;
    const dir = shortDir();
    const endpoint = path.join(dir, 's.sock');
    const owner = { endpoint, createEndpointServer: () => net.createServer(socket => socket.end()) };
    owner.server = owner.createEndpointServer();
    await new Promise(resolve => owner.server.listen(endpoint, resolve));
    const first = owner.server;
    assert.equal(await recoverMissingEndpoint(owner), false, 'present file: no-op');
    fs.unlinkSync(endpoint);
    assert.equal(await recoverMissingEndpoint(owner), true);
    assert.notEqual(owner.server, first);
    assert.deepEqual(owner.retiredServers, [first]);
    assert.equal(first.listening, true, 'the retired listener stays open until its owner closes');
    assert.equal(await connects(endpoint), true);
    // Disposed while a recovery is under way: the new listener is dropped.
    fs.unlinkSync(endpoint);
    const pending = recoverMissingEndpoint(owner);
    const live = owner.server;
    owner.server = null;
    assert.equal(await pending, false);
    closeRetiredServers(owner);
    await new Promise(resolve => live.close(resolve));
    assert.deepEqual(owner.retiredServers, []);
    assert.equal(await recoverMissingEndpoint(owner), false, 'no server: nothing to recover');
    assert.equal(await recoverMissingEndpoint({ ...owner, server: live, platform: 'win32' }), false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

module.exports = { registerUnixEndpointRecoverTests };
