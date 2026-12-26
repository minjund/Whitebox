'use strict';

function registerTerminalIpc({ ipcMain, requireTrustedSender, requireTerminalSender = (event) => requireTrustedSender(event), onWindowResize = () => {}, trustedSender, manager, viewers = () => null, groupStoreFile, isCmuxEnabled = () => false, cmuxClient, onCmuxInventory = () => {}, isProviderVisible = () => true, listWslDistros, sendError, createTerminal = null }) {
  const { CmuxClient } = require('../cmuxClient');
  const cmux = cmuxClient || new CmuxClient();
  for (const operation of ['list', 'read', 'frame', 'focus', 'input', 'arrange']) {
    ipcMain.handle(`cmux:${operation}`, (event, ...args) => {
      requireTrustedSender(event);
      if (!isCmuxEnabled()) {
        cmux.entries = [];
        if (operation === 'list') return { installed: false, enabled: false, entries: [], groups: [] };
        throw new Error('설정에서 cmux 플러그인을 연결하세요.');
      }
      if (operation === 'list') return cmux.list().then(result => {
        // A settings change can overtake an in-flight native inventory read.
        if (!isCmuxEnabled()) { cmux.entries = []; return { installed: false, enabled: false, entries: [], groups: [] }; }
        onCmuxInventory(result);
        return { ...result, enabled: true };
      });
      return cmux[operation](...args);
    });
  }
  let groups;
  const presentedTerminals = new Set();
  const tmuxPresentation = new (require('../managedTmuxRuntime').ManagedTmuxRuntime)();
  const executePresentation = require('util').promisify(require('child_process').execFile);
  async function presentGroups(result) {
    // Existing long-lived hosts may predate the embedded presentation default.
    // Change only the exact managed session, leaving user tmux defaults alone.
    await Promise.all(result.flatMap(group => group.members).map(async member => {
      const terminal = member.terminal;
      if (!terminal || terminal.backend !== 'managed-tmux' || !terminal.managedTmuxSession || !terminal.tmuxSocket || presentedTerminals.has(terminal.id)) return;
      const command = tmuxPresentation.command(terminal, ['set-option', '-t', terminal.managedTmuxSession, 'status', 'off']);
      try {
        await executePresentation(command.file, command.args, { timeout: 5000, windowsHide: true });
        presentedTerminals.add(terminal.id);
      } catch (_) { /* A newly spawning session is retried on the next inventory. */ }
    }));
    return result;
  }
  for (const operation of ['list', 'create', 'add', 'remove', 'delete', 'rename', 'instruct']) {
    ipcMain.handle(`terminal-groups:${operation}`, (event, ...args) => {
      requireTrustedSender(event);
      if (!groups) {
        const { TerminalGroups } = require('../terminalGroups');
        groups = new TerminalGroups({ manager, storeFile: groupStoreFile, isProviderVisible });
      }
      const result = groups[operation](...args);
      return operation === 'list' ? result.then(presentGroups) : result;
    });
  }
  // A terminal pulled out into its own window reads the inventory and its own
  // terminal through these; everything else stays with the main window.
  ipcMain.handle('terminals:list', async event => {
    requireTerminalSender(event);
    const host = requireManager(manager);
    // Startup may still be connecting to the persistent host. Its local cache
    // starts empty; treating that as inventory permanently prunes saved layouts.
    // Propagate connection failures so the renderer leaves saved state intact.
    const sessions = await (host.listFresh ? host.listFresh() : host.list());
    return sessions.filter(session => !session.transient && (session.type !== 'agent' || isProviderVisible(session.provider)));
  });
  ipcMain.handle('wsl:list-distros', event => {
    requireTrustedSender(event);
    return listWslDistros();
  });
  ipcMain.handle('terminals:get', async (event, id, includeReplay = true) => {
    requireTerminalSender(event, id);
    const session = manager() ? await manager().get(id, includeReplay !== false) : null;
    return session && (session.transient || (session.type === 'agent' && !isProviderVisible(session.provider))) ? null : session;
  });
  ipcMain.handle('terminals:create', (event, options) => {
    requireTrustedSender(event);
    if (options && options.type === 'agent' && !isProviderVisible(options.provider)) throw new Error('설정에서 숨긴 AI는 실행할 수 없습니다.');
    return createTerminal ? createTerminal(options || {}) : requireManager(manager).create(options || {});
  });
  ipcMain.handle('terminals:write', async (event, id, data, options) => {
    requireTerminalSender(event, id);
    try {
      const result = await Promise.resolve(requireManager(manager).write(id, data, options || {}));
      return { terminalWriteEnvelope: 1, ok: true, result };
    } catch (error) {
      return {
        terminalWriteEnvelope: 1,
        ok: false,
        error: {
          message: String(error?.message || error || '명령창 입력 전송 실패'),
          code: String(error?.code || ''),
          deliveryId: String(error?.deliveryId || ''),
          deliveryState: ['rejected', 'unknown'].includes(error?.deliveryState)
            ? error.deliveryState
            : '',
        },
      };
    }
  });
  ipcMain.handle('terminals:command', (event, id, command, options) => {
    requireTrustedSender(event);
    return requireManager(manager).command(id, command, options || {});
  });
  ipcMain.handle('terminals:respond', (event, id, choiceKey) => {
    requireTrustedSender(event);
    return requireManager(manager).respond(id, choiceKey);
  });
  ipcMain.handle('terminals:resize', async (event, id, cols, rows) => {
    const sender = requireTerminalSender(event, id);
    const terminalManager = requireManager(manager), phones = viewers();
    // While a phone is attached, the most recently active viewer sets the size.
    const result = await (phones?.watched(id) ? phones.deskResize(id, cols, rows) : terminalManager.resize(id, cols, rows));
    // The main window keeps the terminal off screen meanwhile; its copy follows
    // the grid the terminal's own window gave the PTY.
    if (sender !== 'main' && result?.ok) onWindowResize(String(id), result.cols, result.rows);
    return result;
  });
  // Typing, clicking or pasting in a desktop pane takes the size back from a phone.
  ipcMain.handle('terminals:desk-active', (event, id) => {
    requireTerminalSender(event, id);
    const phones = viewers();
    return phones ? phones.deskActive(String(id || '')) : false;
  });
  for (const operation of ['signal', 'restart', 'reconnect', 'detach', 'stop', 'close', 'retire']) {
    ipcMain.handle(`terminals:${operation}`, (event, ...args) => {
      if (operation === 'reconnect') requireTerminalSender(event, args[0]);
      else requireTrustedSender(event);
      return requireManager(manager)[operation](...args);
    });
  }
}

function requireManager(getManager) {
  const terminalManager = getManager();
  if (!terminalManager) throw new Error('명령창 기능이 아직 준비되지 않았습니다.');
  return terminalManager;
}

module.exports = { registerTerminalIpc };
