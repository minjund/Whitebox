'use strict';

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

async function terminalWrite(id, data, options) {
  const value = await ipcRenderer.invoke('terminals:write', id, data, options);
  return unwrapTerminalWriteEnvelope(value);
}

contextBridge.exposeInMainWorld('whitebox', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  rendererReady: () => ipcRenderer.invoke('app:renderer-ready'),
  backgroundState: () => ipcRenderer.invoke('app:background-state'),
  showApp: () => ipcRenderer.invoke('app:show'),
  onNavigateBack: callback => {
    const handler = () => callback();
    ipcRenderer.on('app:navigate-back', handler);
    return () => ipcRenderer.removeListener('app:navigate-back', handler);
  },
  setLocale: locale => ipcRenderer.invoke('app:set-locale', locale),
  setThemeAppearance: (theme, followsSystem) => ipcRenderer.invoke('app:set-theme-appearance', theme, followsSystem),
  setLookAppearance: look => ipcRenderer.invoke('app:set-look-appearance', look),
  setProviderVisibility: preference => ipcRenderer.invoke('app:set-provider-visibility', preference),
  ackAttentionActivation: result => ipcRenderer.invoke('app:ack-attention-activation', result),
  syncAttentionPrompts: prompts => ipcRenderer.invoke('app:sync-attention-prompts', prompts),
  setAttentionPopups: preference => ipcRenderer.invoke('app:set-attention-popups', preference),
  setQuestionnairePreference: preference => ipcRenderer.invoke('app:set-questionnaire-preference', preference),
  notifyAttentionPrompt: prompt => ipcRenderer.invoke('app:notify-attention-prompt', prompt),
  checkForUpdate: () => ipcRenderer.invoke('app:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('app:update-download'),
  openDownloadedUpdate: () => ipcRenderer.invoke('app:update-open'),
  installDownloadedUpdate: () => ipcRenderer.invoke('app:update-install'),
  openUpdateRelease: () => ipcRenderer.invoke('app:update-open-release'),
  snapshot: () => ipcRenderer.invoke('agents:snapshot'),
  sessionDetail: sessionId => ipcRenderer.invoke('agents:detail', sessionId),
  retryQuestionnaire: sessionId => ipcRenderer.invoke('agents:retry-questionnaire', sessionId),
  runAgent: options => ipcRenderer.invoke('agents:run', options),
  stopAgent: runId => ipcRenderer.invoke('agents:stop', runId),
  pauseAgent: runId => ipcRenderer.invoke('agents:pause', runId),
  resumeAgentRun: runId => ipcRenderer.invoke('agents:resume-run', runId),
  retryAgent: runId => ipcRenderer.invoke('agents:retry', runId),
  activeRuns: () => ipcRenderer.invoke('agents:active-runs'),
  probeProviders: () => ipcRenderer.invoke('providers:probe'),
  listSources: () => ipcRenderer.invoke('sources:list'),
  refreshSources: () => ipcRenderer.invoke('sources:refresh'),
  setSourcePluginEnabled: (pluginId, enabled) => ipcRenderer.invoke('sources:set-enabled', pluginId, enabled),
  startSourceTask: (pluginId, input) => ipcRenderer.invoke('sources:start', pluginId, input),
  controlSourceSession: (sessionId, action, input) => ipcRenderer.invoke('sources:control', sessionId, action, input),
  prepareSourceDelete: sessionId => ipcRenderer.invoke('sources:prepare-delete', sessionId),
  pickAsideHistoryFolder: () => ipcRenderer.invoke('sources:pick-history-folder'),
  removeAsideHistoryFolder: folder => ipcRenderer.invoke('sources:remove-history-folder', folder),
  terminalJevStatus: () => ipcRenderer.invoke('terminals:jev-status'),
  terminalJevReveal: () => ipcRenderer.invoke('terminals:jev-reveal'),
  terminalJevConfigure: payload => ipcRenderer.invoke('terminals:jev-configure', payload),
  onTerminalReview: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:review-state', listener);
    return () => ipcRenderer.removeListener('terminals:review-state', listener);
  },
  terminalReviewModels: () => ipcRenderer.invoke('terminals:review-models'),
  listWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  addWorkspaces: () => ipcRenderer.invoke('workspaces:add'),
  removeWorkspace: folder => ipcRenderer.invoke('workspaces:remove', folder),
  pickWorkspace: () => ipcRenderer.invoke('workspaces:pick'),
  openExternal: url => ipcRenderer.invoke('external:open', url),
  openSessionOrigin: session => ipcRenderer.invoke('agents:open-origin', session),
  writeClipboard: value => ipcRenderer.invoke('clipboard:write', value),
  bridgeCommand: provider => ipcRenderer.invoke('bridge:command', provider),
  terminalList: () => ipcRenderer.invoke('terminals:list'),
  wslDistros: () => ipcRenderer.invoke('wsl:list-distros'),
  terminalGet: (id, includeReplay = true) => ipcRenderer.invoke('terminals:get', id, includeReplay),
  terminalCompletionRead: payload => ipcRenderer.invoke('terminals:completion-read', payload),
  terminalCollaboration: payload => ipcRenderer.invoke('terminals:collaboration', payload),
  slashCommands: payload => ipcRenderer.invoke('terminals:slash-commands', payload),
  terminalConversation: payload => ipcRenderer.invoke('terminals:conversation', payload),
  providerUsage: () => ipcRenderer.invoke('providers:usage'),
  setClaudeProfileHidden: (id, hidden) => ipcRenderer.invoke('providers:set-claude-profile-hidden', id, hidden === true),
  onClaudeProfileVisibility: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('providers:claude-profile-visibility', listener);
    return () => ipcRenderer.removeListener('providers:claude-profile-visibility', listener);
  },
  hookQuestions: () => ipcRenderer.invoke('attention:hook-questions'),
  answerHookQuestion: payload => ipcRenderer.invoke('attention:hook-answer', payload),
  terminalConversationOlder: payload => ipcRenderer.invoke('terminals:conversation-older', payload),
  terminalConversationDetail: payload => ipcRenderer.invoke('terminals:conversation-detail', payload),
  saveChatAttachment: payload => ipcRenderer.invoke('terminals:chat-attachment', payload),
  terminalReview: payload => ipcRenderer.invoke('terminals:review', payload),
  claudeLoginTerminal: payload => ipcRenderer.invoke('terminals:claude-login', payload),
  terminalCreate: options => ipcRenderer.invoke('terminals:create', options),
  terminalWrite,
  terminalCommand: (id, command, options) => ipcRenderer.invoke('terminals:command', id, command, options),
  terminalRespond: (id, choiceKey) => ipcRenderer.invoke('terminals:respond', id, choiceKey),
  terminalResize: (id, cols, rows) => ipcRenderer.invoke('terminals:resize', id, cols, rows),
  terminalDeskActive: id => ipcRenderer.invoke('terminals:desk-active', id),
  terminalSignal: (id, signal) => ipcRenderer.invoke('terminals:signal', id, signal),
  terminalRestart: id => ipcRenderer.invoke('terminals:restart', id),
  terminalReconnect: id => ipcRenderer.invoke('terminals:reconnect', id),
  terminalDetach: id => ipcRenderer.invoke('terminals:detach', id),
  terminalStop: id => ipcRenderer.invoke('terminals:stop', id),
  terminalClose: id => ipcRenderer.invoke('terminals:close', id),
  terminalRetire: id => ipcRenderer.invoke('terminals:retire', id),
  terminalGroups: () => ipcRenderer.invoke('terminal-groups:list'),
  cmuxList: () => ipcRenderer.invoke('cmux:list'),
  cmuxRead: id => ipcRenderer.invoke('cmux:read', id),
  cmuxFrame: id => ipcRenderer.invoke('cmux:frame', id),
  cmuxFocus: id => ipcRenderer.invoke('cmux:focus', id),
  cmuxInput: (id, data) => ipcRenderer.invoke('cmux:input', id, data),
  cmuxArrange: (id, options) => ipcRenderer.invoke('cmux:arrange', id, options),
  terminalGroupCreate: options => ipcRenderer.invoke('terminal-groups:create', options),
  terminalGroupAdd: (id, options) => ipcRenderer.invoke('terminal-groups:add', id, options),
  terminalGroupRemove: (id, creationId) => ipcRenderer.invoke('terminal-groups:remove', id, creationId),
  terminalGroupDelete: id => ipcRenderer.invoke('terminal-groups:delete', id),
  terminalGroupInstruct: (id, creationId) => ipcRenderer.invoke('terminal-groups:instruct', id, creationId),
  terminalGroupRename: (id, name) => ipcRenderer.invoke('terminal-groups:rename', id, name),
  tmuxSendText: options => ipcRenderer.invoke('tmux:send-text', options),
  tmuxSendKey: options => ipcRenderer.invoke('tmux:send-key', options),
  tmuxCapture: options => ipcRenderer.invoke('tmux:capture', options),
  tmuxNewSession: options => ipcRenderer.invoke('tmux:new-session', options),
  tmuxNewWindow: options => ipcRenderer.invoke('tmux:new-window', options),
  tmuxSplitPane: options => ipcRenderer.invoke('tmux:split-pane', options),
  tmuxRenameSession: options => ipcRenderer.invoke('tmux:rename-session', options),
  tmuxRenameWindow: options => ipcRenderer.invoke('tmux:rename-window', options),
  tmuxSelectLayout: options => ipcRenderer.invoke('tmux:select-layout', options),
  tmuxKillPane: options => ipcRenderer.invoke('tmux:kill-pane', options),
  tmuxKillWindow: options => ipcRenderer.invoke('tmux:kill-window', options),
  tmuxKillSession: options => ipcRenderer.invoke('tmux:kill-session', options),
  onTerminalData: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:data', handler);
    return () => ipcRenderer.removeListener('terminals:data', handler);
  },
  phoneStatus: () => ipcRenderer.invoke('phone:status'),
  setPhoneEnabled: enabled => ipcRenderer.invoke('phone:set-enabled', Boolean(enabled)),
  removePhonePush: id => ipcRenderer.invoke('phone:push-remove', String(id || '')),
  onPhoneTrashRequest: callback => {
    ipcRenderer.on('phone:trash-request', (_event, payload) => callback(payload));
  },
  phoneTrashResult: payload => ipcRenderer.invoke('phone:trash-result', payload),
  onPhoneStatus: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('phone:status', handler);
    return () => ipcRenderer.removeListener('phone:status', handler);
  },
  onTerminalViewers: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:viewers', handler);
    return () => ipcRenderer.removeListener('terminals:viewers', handler);
  },
  onTerminalState: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:state', handler);
    return () => ipcRenderer.removeListener('terminals:state', handler);
  },
  onTerminalError: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:error', handler);
    return () => ipcRenderer.removeListener('terminals:error', handler);
  },
  onTerminalConnection: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:connection', handler);
    return () => ipcRenderer.removeListener('terminals:connection', handler);
  },
  onSnapshot: callback => {
    const handler = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('agents:snapshot', handler);
    return () => ipcRenderer.removeListener('agents:snapshot', handler);
  },
  onMonitorError: callback => {
    const handler = (_event, message) => callback(String(message || ''));
    ipcRenderer.on('agents:monitor-error', handler);
    return () => ipcRenderer.removeListener('agents:monitor-error', handler);
  },
  onAttentionRequested: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('agents:attention-requested', handler);
    return () => ipcRenderer.removeListener('agents:attention-requested', handler);
  },
  onTerminalPromptResolved: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('agents:terminal-prompt-resolved', handler);
    return () => ipcRenderer.removeListener('agents:terminal-prompt-resolved', handler);
  },
  // A terminal pulled out into a window of its own.
  terminalWindowOpen: (id, options) => ipcRenderer.invoke('terminal-window:open', id, options),
  terminalWindowClose: id => ipcRenderer.invoke('terminal-window:close', id),
  terminalWindowList: () => ipcRenderer.invoke('terminal-window:list'),
  terminalWindowTitle: (id, options) => ipcRenderer.invoke('terminal-window:title', id, options),
  terminalWindowDropResult: (requestId, docked) => ipcRenderer.invoke('terminal-window:drop-result', requestId, Boolean(docked)),
  terminalWindowSnapshot: rect => ipcRenderer.invoke('terminal-window:snapshot', rect),
  terminalWindowPrepare: (id, options) => ipcRenderer.invoke('terminal-window:prepare', id, options),
  terminalWindowTearMove: (id, point) => ipcRenderer.send('terminal-window:tear-move', id, point),
  terminalWindowTearHide: id => ipcRenderer.invoke('terminal-window:tear-hide', id),
  terminalWindowTearCancel: id => ipcRenderer.invoke('terminal-window:tear-cancel', id),
  terminalWindowState: (id, state) => ipcRenderer.invoke('terminal-window:state', id, state),
  terminalWindowSyncDone: requestId => ipcRenderer.invoke('terminal-window:sync-done', requestId),
  onTerminalWindowChanged: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:changed', handler);
    return () => ipcRenderer.removeListener('terminal-window:changed', handler);
  },
  onTerminalWindowHover: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:hover', handler);
    return () => ipcRenderer.removeListener('terminal-window:hover', handler);
  },
  onTerminalWindowDrop: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:drop', handler);
    return () => ipcRenderer.removeListener('terminal-window:drop', handler);
  },
  onTerminalWindowChatJobs: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:chat-jobs', handler);
    return () => ipcRenderer.removeListener('terminal-window:chat-jobs', handler);
  },
  onTerminalWindowMode: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:mode', handler);
    return () => ipcRenderer.removeListener('terminal-window:mode', handler);
  },
  onTerminalWindowSyncRequest: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal-window:sync-request', handler);
    return () => ipcRenderer.removeListener('terminal-window:sync-request', handler);
  },
  onTerminalGrid: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('terminals:grid', handler);
    return () => ipcRenderer.removeListener('terminals:grid', handler);
  },
  onUpdateState: callback => {
    const handler = (_event, update) => callback(update);
    ipcRenderer.on('app:update-state', handler);
    return () => ipcRenderer.removeListener('app:update-state', handler);
  },
});
