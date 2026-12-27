'use strict';

// The bridge of a terminal window pulled out of the main window. It carries
// only what one terminal needs: its output, input, size, its chat and the
// drag of its own header. Main checks each request against the terminal this window
// shows.
const { contextBridge, ipcRenderer } = require('electron');

function unwrapTerminalWriteEnvelope(value) {
  if (!value || value.terminalWriteEnvelope !== 1) return value;
  if (value.ok) return value.result;
  const details = value.error && typeof value.error === 'object' ? value.error : {};
  const error = new Error(String(details.message || '명령창 입력 전송 실패'));
  if (details.code) error.code = String(details.code);
  if (details.deliveryId) error.deliveryId = String(details.deliveryId);
  if (['rejected', 'unknown'].includes(details.deliveryState)) error.deliveryState = details.deliveryState;
  throw error;
}

const listen = channel => callback => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('whitebox', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  setThemeAppearance: () => Promise.resolve(false),
  terminalList: () => ipcRenderer.invoke('terminals:list'),
  terminalGet: (id, includeReplay = true) => ipcRenderer.invoke('terminals:get', id, includeReplay),
  terminalWrite: async (id, data, options) => unwrapTerminalWriteEnvelope(await ipcRenderer.invoke('terminals:write', id, data, options)),
  terminalResize: (id, cols, rows) => ipcRenderer.invoke('terminals:resize', id, cols, rows),
  terminalDeskActive: id => ipcRenderer.invoke('terminals:desk-active', id),
  terminalReconnect: id => ipcRenderer.invoke('terminals:reconnect', id),
  onTerminalData: listen('terminals:data'),
  onTerminalState: listen('terminals:state'),
  onTerminalError: listen('terminals:error'),
  onTerminalConnection: listen('terminals:connection'),
  onTerminalViewers: listen('terminals:viewers'),
  // The chat of this window's terminal (main accepts them for that terminal only).
  terminalCollaboration: payload => ipcRenderer.invoke('terminals:collaboration', payload),
  slashCommands: payload => ipcRenderer.invoke('terminals:slash-commands', payload),
  terminalConversation: payload => ipcRenderer.invoke('terminals:conversation', payload),
  terminalConversationOlder: payload => ipcRenderer.invoke('terminals:conversation-older', payload),
  terminalConversationDetail: payload => ipcRenderer.invoke('terminals:conversation-detail', payload),
  providerUsage: () => ipcRenderer.invoke('providers:usage'),
  onClaudeProfileVisibility: listen('providers:claude-profile-visibility'),
  hookQuestions: () => ipcRenderer.invoke('attention:hook-questions'),
  answerHookQuestion: payload => ipcRenderer.invoke('attention:hook-answer', payload),
  saveChatAttachment: payload => ipcRenderer.invoke('terminals:chat-attachment', payload),
  writeClipboard: value => ipcRenderer.invoke('clipboard:write', value),
  openExternal: url => ipcRenderer.invoke('external:open', url),
  terminalWindow: {
    dragStart: point => ipcRenderer.invoke('terminal-window:drag-start', point),
    dragMove: point => ipcRenderer.send('terminal-window:drag-move', point),
    dragEnd: (point, cancelled = false) => ipcRenderer.invoke('terminal-window:drag-end', point, Boolean(cancelled)),
    toggleMaximize: () => ipcRenderer.invoke('terminal-window:toggle-maximize'),
    setPinned: value => ipcRenderer.invoke('terminal-window:pin', value === true),
    onPinned: listen('detached:pinned'),
    onTitle: listen('detached:title'),
    onPreview: listen('detached:preview'),
    onActivate: listen('detached:activate'),
    onState: listen('detached:state'),
    chatJobs: value => ipcRenderer.send('terminal-window:chat-jobs', value),
    setMode: mode => ipcRenderer.send('terminal-window:mode', mode),
    freshSync: () => ipcRenderer.invoke('terminal-window:fresh-sync'),
  },
});
