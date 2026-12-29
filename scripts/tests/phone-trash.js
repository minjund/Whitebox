'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { PhoneWeb } = require('../../src/phoneWeb');

module.exports = async function checkPhoneTrash({ BrowserWindow, ipcMain, win, evaluate, waitFor, manager, root }) {
  const storedTrash = () => evaluate("JSON.parse(localStorage.getItem('whitebox:workspace:v2')).trash");
  const create = async () => {
    await evaluate("WhiteboxWorkspace.createTerminal('')");
    const id = await evaluate('WhiteboxWorkspace.getState().activeId');
    for (let attempt = 0; attempt < 100 && !manager.get(id)?.pid; attempt++) await delay(50);
    assert.ok(manager.get(id)?.pid, 'the terminal has a live process before it can be archived');
    return manager.get(id);
  };
  const first = await create();
  const second = await create();
  assert.notEqual(first.id, second.id);
  const pending = new Map();
  ipcMain.handle('phone:trash-result', (event, result) => {
    assert.equal(event.sender.id, win.webContents.id);
    pending.get(result.requestId)?.(result);
  });
  const desktopTrash = payload => new Promise((resolve, reject) => {
    const requestId = randomUUID();
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('Desktop trash IPC timed out')); }, 14_000);
    pending.set(requestId, ({ error, value }) => {
      clearTimeout(timer);
      pending.delete(requestId);
      if (error) reject(new Error(error));
      else resolve(value);
    });
    win.webContents.send('phone:trash-request', { requestId, ...payload, provider: 'claude' });
  });
  const web = new PhoneWeb({ bindHost: '127.0.0.1', root, trash: desktopTrash,
    request: async () => ({ panels: [{ id: 'fixture-panel', name: 'Fixture panel', terminals: [first, second]
      .map(session => ({ id: session.id, provider: 'claude', title: 'Session', running: manager.get(session.id)?.status === 'running' })) }] }),
    chat: { read: async ({ surfaceId }) => {
      const session = manager.get(surfaceId);
      return { available: true, provider: 'claude', creationId: session.creationId, providerPid: session.pid, messages: [] };
    } },
  });
  const phone = new BrowserWindow({ show: false, width: 390, height: 844, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  const read = expression => phone.webContents.executeJavaScript(expression, true);
  const phoneWait = async (expression, label) => {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await read(expression)) return;
      await delay(100);
    }
    throw new Error(label);
  };
  const click = selector => read(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const move = async session => {
    const selector = `[data-surface="${session.id}"]`;
    await phoneWait(`document.querySelector(${JSON.stringify(selector)})`, 'the mobile list shows the live session');
    await click(selector);
    await phoneWait("!document.querySelector('#trashMove').hidden", 'the chat has its terminal identity');
    await click('#trashMove');
    assert.equal(await read("document.querySelector('#trashConfirm').open"), true);
    await click('#trashCancel');
    assert.equal(manager.get(session.id).status, 'running', 'cancel leaves the live session alone');
    await click('#trashMove');
    await click('#trashAccept');
    await phoneWait("!document.querySelector('#phoneTrash').hidden && document.querySelectorAll('.trash-item').length === 1", 'the mobile trash shows the moved chat');
    assert.equal(manager.get(session.id).status, 'stopped');
    assert.equal(manager.get(session.id).pid, null);
    assert.ok((await storedTrash()).some(item => item.id === session.id && item.creationId === session.creationId));
  };
  try {
    await web.listen('127.0.0.1', 0);
    web.listening.port = web.server.address().port;
    await phone.loadURL(`http://127.0.0.1:${web.listening.port}`);
    await phoneWait("document.querySelector('#trashOpen').textContent", 'the mobile trash button loads');
    await click('#trashOpen');
    await phoneWait("!document.querySelector('#trashNotice').hidden", 'empty trash is indicated');
    await click('#trashBack');
    await move(first);
    const [archived] = (await desktopTrash({ action: 'list' })).items;
    assert.equal(archived.id, first.id);
    assert.equal(archived.creationId, first.creationId);
    assert.equal(archived.restorable, true);
    await assert.rejects(desktopTrash({ action: 'purge', id: first.id, creationId: first.creationId, deletedAt: '2020-01-01T00:00:00.000Z' }), /[\s\S]+/u);
    assert.ok(manager.get(first.id), 'a stale archive identity cannot remove the record');
    phone.setContentSize(320, 650);
    await phoneWait('innerWidth === 320', 'narrow mobile viewport');
    assert.ok(await read('document.documentElement.scrollWidth <= innerWidth'), 'trash controls fit a 320px viewport');
    await click('.trash-item button:not(.trash-danger)');
    await phoneWait("!document.querySelector('.trash-item')", 'restoring removes the entry from the mobile trash');
    assert.equal(manager.get(first.id).status, 'stopped', 'restore never starts another process');
    assert.equal(await evaluate('WhiteboxWorkspace.getState().activeId'), second.id, 'remote restore keeps the desktop selection');
    await click('#trashBack');
    await move(second);
    await click('.trash-item button.trash-danger');
    await click('#trashCancel');
    assert.ok(manager.get(second.id), 'cancel preserves the archived record');
    await click('.trash-item button.trash-danger');
    await click('#trashAccept');
    await phoneWait("!document.querySelector('.trash-item')", 'permanent deletion removes the entry');
    assert.equal(manager.get(second.id), null);
    assert.deepEqual(await storedTrash(), []);
    await waitFor('WhiteboxWorkspace.getState().trash.length === 0', 'desktop and mobile share the trash');
    console.log('PASS phone trash: real mobile page and workspace IPC, confirmed move and purge, canceled operations, stale archive rejection, read-only restore, and narrow layout');
  } finally {
    phone.destroy();
    await web.dispose();
    ipcMain.removeHandler('phone:trash-result');
  }
};
