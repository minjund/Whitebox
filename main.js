'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Tray, Menu, net, Notification, screen, nativeImage, session, safeStorage, systemPreferences, nativeTheme } = require('electron');
const { disableMacTextSubstitutions } = require('./src/macTextSubstitution');
if (process.env.WHITEBOX_INTERIM_PROFILE_GUARD === '1') {
  require('./src/interimProfileGuardProcess');
} else {
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { fileURLToPath, pathToFileURL } = require('url');
const { Worker } = require('worker_threads');
const { execFile } = require('child_process');
const { AgentRunner, probeProviders } = require('./src/agentRunner');
const { BackgroundQuestionnaire } = require('./src/backgroundQuestionnaire');
const { TerminalReview } = require('./src/terminalReview');
const { CmuxClient } = require('./src/cmuxClient');
const { CmuxMembership } = require('./src/cmuxMembership');
const { QuestionnairePreferenceStore } = require('./src/questionnairePreferenceStore');
const { bindWindowNavigation } = require('./src/windowNavigation');
const { snapshotWithoutSessions, refreshedSnapshot } = require('./src/agentMonitor');
const { providerList, blankUsage } = require('./src/providerRegistry');
const { TerminalManager, isInternalTerminalProjectionSessionId } = require('./src/terminalManager');
const { TerminalHostClient, launchTerminalHost, resolveTerminalHostExecutable, requiresUpdateShutdown } = require('./src/terminalHost');
const { externalTerminalHost } = require('./src/updateWorkloadScope');
const { prepareTerminalHostRuntime } = require('./src/terminalHostRuntime');
const { TmuxController } = require('./src/tmuxController');
const { normalizeWslList } = require('./src/tmuxMonitor');
const { UpdateManager } = require('./src/updateManager');
const {
  findInstalledDesktopApp,
  canInstallSilently,
  preflightAutomaticUpdate,
  macAppBundlePath,
  launchDownloadedUpdate,
  readDesktopAppVersion,
  verifyDownloadedInstaller,
} = require('./src/updateInstaller');
const {
  LEGACY_READY_PATH_ENV,
  LEGACY_READY_TOKEN_ENV,
  READY_PATH_ENV,
  READY_TOKEN_ENV,
  PROFILE_PATH_ENV,
  applyScopedUpdateRelaunchProfile,
  applyWindowsUpdateRelaunchProfile,
  readUpdateRelaunchRequest,
  signalRendererReady,
} = require('./src/updateRelaunch');
const { readWorkspaces, removeWorkspace, writeWorkspaces } = require('./src/workspaceStore');
const { registerAppIpc } = require('./src/ipc/registerAppIpc');
const { registerAgentIpc } = require('./src/ipc/registerAgentIpc');
const { registerTerminalIpc } = require('./src/ipc/registerTerminalIpc');
const { registerTmuxIpc } = require('./src/ipc/registerTmuxIpc');
const { registerWorkspaceIpc } = require('./src/ipc/registerWorkspaceIpc');
const { registerSourcePluginIpc } = require('./src/ipc/registerSourcePluginIpc');
const { reportRecoverableError } = require('./src/diagnostics');
const { markProfileActive, selectBrandUserData } = require('./src/brandMigration');
const { recoverRendererStateFromAlternateProfile } = require('./src/rendererStateRecovery');
const { acquireInterimProfileGuard } = require('./src/interimProfileGuard');
const { AttentionNotifier } = require('./src/attentionNotifier');
const { ProviderVisibilityStore } = require('./src/providerVisibilityStore');
const { ClaudeProfileVisibilityStore } = require('./src/claudeProfileVisibilityStore');
const { AttentionPopupManager } = require('./src/attentionPopupManager');
const { applicationMenuTemplate, closeFocusedWindow } = require('./src/appMenu');
const { mainWindowChrome, syncMainWindowChrome } = require('./src/mainWindowChrome');
const { windowGlass, windowGlassOptions, syncWindowGlass } = require('./src/windowGlass');
const { readAppearance, writeAppearance, windowColors } = require('./src/appearance');
const { TrayPopover } = require('./src/trayPopover');
const { attentionProject } = require('./src/attentionProject');
const { AttentionPopupPreferenceStore } = require('./src/attentionPopupPreferenceStore');
const { AttentionHookServer } = require('./src/attentionHookServer');
const { AttentionHookInstaller } = require('./src/attentionHookInstaller');
const { AttentionActivationCoordinator } = require('./src/attentionActivationCoordinator');
const { macPathEntries } = require('./src/platformPath');
const { SourcePluginControlHost } = require('./src/sourcePlugins/controlHost');
const {
  DESKTOP_SOURCE_PLUGIN_IDS,
  SOURCE_PLUGIN_SETTINGS_VERSION,
  SourcePluginSettingsStore,
  desktopSourcePluginId,
  isSourcePluginEnabled,
} = require('./src/sourcePlugins/settingsStore');
const { applySourcePluginEnabled } = require('./src/sourcePlugins/settingsActivation');
const { summaryForSessions } = require('./src/sourcePlugins/snapshotProjection');
const { normalizeSourceSession } = require('./src/sourcePlugins/contracts');
const { ASIDE_MANIFEST } = require('./src/sourcePlugins/bundled');
const { registerWindowsShellIdentity } = require('./src/windowsShellIdentity');
const { resolveAppIdentity } = require('./src/appIdentity');
const { devUserData, leaveParentWhitebox, resolveSharedState } = require('./src/appSharedState');
const { installDevAppearance, devTitle } = require('./src/devAppearance');
const packageMetadata = require('./package.json');
// Whether this is the installed app or the development app run from a checkout.
const APP_IDENTITY = resolveAppIdentity({ isPackaged: app.isPackaged, appRoot: __dirname });
// A relaunch request belongs to an update of the installed app, never to the dev app.
const pendingUpdateRelaunch = APP_IDENTITY.isDev ? null : readUpdateRelaunchRequest(process.env);
const pendingUpdateProfile = APP_IDENTITY.isDev ? '' : process.env[PROFILE_PATH_ENV];
delete process.env[PROFILE_PATH_ENV];
delete process.env[READY_PATH_ENV];
delete process.env[READY_TOKEN_ENV];
delete process.env[LEGACY_READY_PATH_ENV];
delete process.env[LEGACY_READY_TOKEN_ENV];

const PRODUCT_NAME = 'Whitebox';
const { png: BRAND_ICON_PATH, ico: BRAND_WINDOWS_ICON_PATH, window: BRAND_WINDOW_ICON_PATH } = APP_IDENTITY.icons;
installDevAppearance({ app, identity: APP_IDENTITY, report: error => reportRecoverableError('dev-appearance', error) });
const DEFAULT_LOCALE = 'en';
const MONITOR_INTERVAL_MS = 2_000;
const WSL_DISTRO_CACHE_MS = 60_000;
const ALLOW_UNSIGNED_WINDOWS_UPDATES = packageMetadata.whitebox?.distributionChannel === 'internal'
  && packageMetadata.whitebox?.allowUnsignedWindowsUpdates === true;
const ALLOW_UNSIGNED_MAC_UPDATES = packageMetadata.whitebox?.distributionChannel === 'internal'
  && packageMetadata.whitebox?.allowUnsignedMacUpdates === true;
leaveParentWhitebox(APP_IDENTITY, { env: process.env, home: os.homedir() });
// Electron derives the data folder and the instance lock from this name.
app.setName(APP_IDENTITY.displayName);
// Preserve the executable identity used by macOS LaunchServices and the Dock.
if (process.platform !== 'darwin') process.title = APP_IDENTITY.displayName;
if (process.platform === 'win32') app.setAppUserModelId(APP_IDENTITY.windowsAppUserModelId);
const scopedUpdateProfile = applyScopedUpdateRelaunchProfile({
  app, request: pendingUpdateRelaunch, profilePath: pendingUpdateProfile,
  platform: process.platform,
});
if (!scopedUpdateProfile.applied) applyWindowsUpdateRelaunchProfile({
  app,
  environment: process.env,
  platform: process.platform,
  productName: PRODUCT_NAME,
  request: pendingUpdateRelaunch,
});
const brandUserData = APP_IDENTITY.isDev
  ? devUserData(APP_IDENTITY, { appDataPath: app.getPath('appData'), userDataPath: app.getPath('userData') })
  : selectBrandUserData({ userDataPath: app.getPath('userData') });
for (const selectionError of brandUserData.errors) {
  reportRecoverableError(`brand-user-data:${selectionError.operation}:${selectionError.path}`, new Error(selectionError.message));
}
const rendererSessionDataPath = brandUserData.path || app.getPath('userData');
const runtimeUserDataPath = brandUserData.runtimePath || rendererSessionDataPath;
fs.mkdirSync(runtimeUserDataPath, { recursive: true, mode: 0o700 });
fs.mkdirSync(rendererSessionDataPath, { recursive: true, mode: 0o700 });
app.setPath('userData', runtimeUserDataPath);
app.setPath('sessionData', rendererSessionDataPath);

const demoCapture = process.env.WHITEBOX_DEMO_CAPTURE === '1';
const DESKTOP_NOTIFICATIONS_ENABLED = true;
const ATTENTION_ACTIVATION_HANDOFF_MS = 8_000;
const ATTENTION_PTY_OPEN_TIMEOUT_MS = 12_000;
const UPDATE_HELPER_CANCELLATION_GUARD_MS = 65_000;
let mainWindow = null;
let monitorWorker = null;
let monitorWorkerConfig = null;
let monitorWorkerRestartTimer = null;
let monitorWorkerRestartAttempts = 0;
let runner = null;
let backgroundQuestionnaire = null;
let terminalReview = null;
let terminalCollaboration = null;
let chatCodePolicy = null;
let phoneWeb = null;
// Phone notifications (Web Push) for finished work and questions.
let phoneAlerts = null;
const { TerminalCompletionTracker, applyCompletionBadge } = require('./src/terminalCompletionBadge');
const terminalCompletions = new TerminalCompletionTracker(count => {
  applyCompletionBadge({ app, window: mainWindow, nativeImage }, count);
});
const cmuxClient = new CmuxClient();
let cmuxMembership = null;
let questionnairePreferenceStore = null;
let terminalManager = null;
// Phones attached over SSH (whitebox phone); size follows the last active viewer.
let terminalViewers = null;
let bridgeLauncher = null;
let backgroundTray = null;
let trayPopover = null;
let updateManager = null;
let startupUpdateRetryTimer = null;
let brandRendererStateRecovered = false;
let brandProfileRecoveryInProgress = false;
let interimProfileGuard = null;
let updateInstallPromise = null;
let attentionNotifier = null;
let isQuitting = false;
let systemSessionEnding = false;
let updateHelperCancellationGuardUntil = 0;
let updateHelperCancellationNoticePending = false;
let quitCleanupPromise = null;
let quitCleanupComplete = false;
let appLocale = DEFAULT_LOCALE;
let providerVisibilityStore = null;
let claudeProfileVisibilityStore = null;
let attentionPopupPreferenceStore = null;
let attentionPopupManager = null;
let attentionHookServer = null;
let attentionHookInstaller = null;
let attentionHookIdentity = null;
let attentionHookStatus = { status: 'idle', detail: '' };
let attentionActivationCoordinator = null;
const attentionActivationHandoffs = new Map();
let terminalAttentionPrompts = new Map();
const terminalAttentionDismissals = new Map();
const hookAttentionRequests = new Map();
const pendingTerminalPromptResolutions = new Map();
let sourcePluginControlHost = null;
let sourcePluginSettingsStore = null;
let sourcePluginRefreshTimer = null;
let sourcePluginSettingsUpdateQueue = Promise.resolve();
let pendingAttentionSessionId = '';
let pendingAttentionEvent = 'attention';
let pendingAttentionTarget = {};
let rendererBootstrapped = false;
// Terminals pulled out of the main window into windows of their own.
let terminalWindowsInstance = null;
const terminalWindowDrops = new Map();
const terminalWindowSyncs = new Map();
let terminalWindowDropSequence = 0;
function terminalWindows() {
  if (terminalWindowsInstance) return terminalWindowsInstance;
  const { DetachedTerminals } = require('./src/detachedTerminals');
  const brandWindowIcon = nativeImage.createFromPath(BRAND_WINDOW_ICON_PATH);
  terminalWindowsInstance = new DetachedTerminals({
    BrowserWindow, screen,
    storeFile: userFile('terminal-windows.json'),
    preload: path.join(__dirname, 'preload-detached.js'),
    page: path.join(__dirname, 'renderer', 'detached.html'),
    icon: brandWindowIcon.isEmpty() ? BRAND_ICON_PATH : brandWindowIcon,
    // The header colors of renderer/styles-detached.css.
    background: () => windowColors(appearance()).head,
    symbolColor: () => windowColors(appearance()).symbol,
    glass: () => glassState(),
    mainWindow: () => mainWindow,
    onChange: payload => sendMainWindow('terminal-window:changed', payload),
    onHover: payload => sendMainWindow('terminal-window:hover', payload),
    // Let go over the main window: the workspace says whether a panel there
    // takes the terminal back. No answer within a few seconds keeps it out.
    onDrop: payload => new Promise(resolve => {
      const requestId = `drop:${++terminalWindowDropSequence}`;
      const timer = setTimeout(() => { terminalWindowDrops.delete(requestId); resolve(false); }, 3_000);
      terminalWindowDrops.set(requestId, docked => { clearTimeout(timer); terminalWindowDrops.delete(requestId); resolve(docked === true); });
      if (!sendMainWindow('terminal-window:drop', { ...payload, requestId })) terminalWindowDrops.get(requestId)?.(false);
    }),
    // Windows closed by quitting open again at the next start.
    quitting: () => isQuitting,
    log: error => reportRecoverableError('terminal-window', error),
    openLink: openLinkInBrowser,
  });
  return terminalWindowsInstance;
}
let wslDistroCache = { checkedAt: 0, values: [], pending: null };
const tmuxController = new TmuxController({
  platform: process.platform,
  deliveryStoreFile: () => userFile('tmux-deliveries.json'),
  onPersistenceError: (operation, error) => reportRecoverableError(`tmux-deliveries:${operation}`, error),
});
let availability = {};
let detailRequestId = 0;
const pendingDetails = new Map();
const pendingTerminalBindings = new Map();
let monitorSnapshotRevision = 0;
const MAIN_COPY = {
  ko: {
    trayTooltip: 'Whitebox · 뒤에서 실행 중인 작업 {count}개',
    trayOpen: 'Whitebox 열기',
    traySessions: '작업 {count}개가 뒤에서 실행 중',
    trayQuit: '프로그램 끝내기 · 명령창은 유지, 직접 실행은 중지',
    closeWindow: '창 닫기',
    trayPopoverTerminals: '명령창',
    trayPopoverTerminalsNote: '끝내도 계속 실행',
    trayPopoverRuns: '직접 실행',
    trayPopoverRunsNote: '끝내면 중지',
    trayPopoverUnit: '개',
    trayPopoverRecent: '최근 활동',
    trayPopoverRecentCount: '{count}개',
    trayPopoverMore: '외 {count}개 더 보기 →',
    trayPopoverQuit: '프로그램 끝내기',
    trayPopoverQuitHintRuns: '직접 실행 {count}개 중지',
    trayPopoverQuitHintKeep: '명령창은 계속 실행',
    trayPopoverConfirmTitle: 'Whitebox를 끝낼까요?',
    trayPopoverConfirmKeep: '명령창 {count}개는 그대로 유지돼요',
    trayPopoverConfirmStop: '직접 실행 {count}개는 중지돼요',
    trayPopoverCancel: '취소',
    trayPopoverConfirmQuit: '끝내기',
    trayPopoverRunTitle: '{provider} 직접 실행 {count}개',
    addWorkspaces: '추가할 프로젝트 폴더 선택',
    pickWorkspace: '작업 폴더 선택',
    attentionTitle: '확인 필요',
    attentionBody: '{provider} · {title}',
    completionTitle: '작업 완료',
    completionFallback: 'AI 작업이 완료되었습니다.',
    phonePushDone: '{provider} 작업 완료',
    phonePushWaiting: '{provider} 확인 필요',
    phonePushDoneBody: '작업이 끝났어요.',
    phonePushWaitingBody: '답을 기다리고 있어요.',
    terminalHostReconnecting: '명령창 연결을 자동으로 복구하는 중입니다.',
    terminalHostReconnected: '명령창 연결을 복구했습니다.',
    terminalHostReconnectFailed: '명령창 연결 복구가 지연되고 있습니다. 자동으로 다시 시도합니다: {reason}',
    updateActiveTitle: '실행 중인 작업을 중단하고 업데이트할까요?',
    updateActiveMessage: '실행 중인 명령창 {terminalCount}개와 직접 실행 작업 {runCount}개가 있습니다.',
    updateActiveDetail: '업데이트를 계속하면 Whitebox와 명령창 연결 프로그램을 완전히 종료한 뒤 새 버전을 설치하고 다시 시작합니다. 관리형 명령창 작업은 분리해 유지하지만, 직접 실행 중인 작업은 중단되며 필요하면 업데이트 후 다시 시작해야 합니다.',
    updateLater: '나중에',
    updateNow: '업데이트하고 다시 시작',
    updateForceTitle: '명령창 작업을 강제 종료하고 업데이트할까요?',
    updateForceMessage: '명령창 정리를 완료하지 못했습니다.',
    updateForceDetail: '진행 중인 명령창 작업을 중단하고 종료를 다시 시도합니다. 저장하지 않은 작업은 사라질 수 있습니다. 프로그램 종료를 확인한 뒤 새 버전을 설치하고 다시 시작합니다.\n\n{reason}',
    updateForceNow: '작업 강제 종료 후 업데이트',
    updateCancellationGuardTitle: '업데이트 도우미 종료를 확인하는 중입니다',
    updateCancellationGuardMessage: '지금은 Whitebox를 종료하지 마세요.',
    updateCancellationGuardDetail: '앱을 종료하지 않은 채 최소 60초 기다린 뒤 업데이트를 다시 시도해 주세요.',
    updateCancellationGuardConfirm: '확인',
  },
  en: {
    trayTooltip: 'Whitebox · {count} background tasks',
    trayOpen: 'Open Whitebox',
    traySessions: '{count} background tasks active',
    trayQuit: 'Quit · Keep terminals, stop direct runs',
    closeWindow: 'Close Window',
    trayPopoverTerminals: 'Terminals',
    trayPopoverTerminalsNote: 'Keep running after quit',
    trayPopoverRuns: 'Direct runs',
    trayPopoverRunsNote: 'Stop when you quit',
    trayPopoverUnit: '',
    trayPopoverRecent: 'Recent activity',
    trayPopoverRecentCount: '{count}',
    trayPopoverMore: '{count} more →',
    trayPopoverQuit: 'Quit Whitebox',
    trayPopoverQuitHintRuns: 'Stops {count} direct runs',
    trayPopoverQuitHintKeep: 'Terminals keep running',
    trayPopoverConfirmTitle: 'Quit Whitebox?',
    trayPopoverConfirmKeep: '{count} terminals keep running',
    trayPopoverConfirmStop: '{count} direct runs will stop',
    trayPopoverCancel: 'Cancel',
    trayPopoverConfirmQuit: 'Quit',
    trayPopoverRunTitle: '{provider} direct runs · {count}',
    addWorkspaces: 'Choose a project folder to add',
    pickWorkspace: 'Choose workspace',
    attentionTitle: 'Confirmation needed',
    attentionBody: '{provider} · {title}',
    completionTitle: 'Task completed',
    completionFallback: 'The AI task is complete.',
    phonePushDone: '{provider} finished',
    phonePushWaiting: '{provider} needs you',
    phonePushDoneBody: 'The work is done.',
    phonePushWaitingBody: 'Waiting for your answer.',
    terminalHostReconnecting: 'Restoring the terminal connection automatically.',
    terminalHostReconnected: 'Terminal connection restored.',
    terminalHostReconnectFailed: 'Terminal recovery is delayed and will retry automatically: {reason}',
    updateActiveTitle: 'Interrupt running work and update?',
    updateActiveMessage: '{terminalCount} terminal tasks and {runCount} direct runs are still active.',
    updateActiveDetail: 'Continuing will fully close Whitebox and its terminal host, install the new version, and restart the app. Managed terminal work is detached and kept running, but direct work is stopped and may need to be restarted after the update.',
    updateLater: 'Later',
    updateNow: 'Update and restart',
    updateForceTitle: 'Force-stop terminal work and update?',
    updateForceMessage: 'Terminal cleanup could not finish.',
    updateForceDetail: 'Interrupt active terminal work and retry termination. Unsaved work may be lost. The new version will install and restart after process shutdown is confirmed.\n\n{reason}',
    updateForceNow: 'Force-stop work and update',
    updateCancellationGuardTitle: 'Waiting for the update helper to stop',
    updateCancellationGuardMessage: 'Do not quit Whitebox yet.',
    updateCancellationGuardDetail: 'Keep the app open for at least 60 seconds, then try the update again.',
    updateCancellationGuardConfirm: 'OK',
  },
  'zh-CN': {
    trayTooltip: 'Whitebox · {count} 个后台任务',
    trayOpen: '打开 Whitebox',
    traySessions: '正在保持 {count} 个后台任务',
    trayQuit: '退出 · 保留终端并停止直接运行',
    closeWindow: '关闭窗口',
    trayPopoverTerminals: '终端',
    trayPopoverTerminalsNote: '退出后继续运行',
    trayPopoverRuns: '直接运行',
    trayPopoverRunsNote: '退出时停止',
    trayPopoverUnit: '个',
    trayPopoverRecent: '最近活动',
    trayPopoverRecentCount: '{count} 个',
    trayPopoverMore: '还有 {count} 个 →',
    trayPopoverQuit: '退出 Whitebox',
    trayPopoverQuitHintRuns: '停止 {count} 个直接运行',
    trayPopoverQuitHintKeep: '终端继续运行',
    trayPopoverConfirmTitle: '要退出 Whitebox 吗？',
    trayPopoverConfirmKeep: '{count} 个终端将继续运行',
    trayPopoverConfirmStop: '{count} 个直接运行将停止',
    trayPopoverCancel: '取消',
    trayPopoverConfirmQuit: '退出',
    trayPopoverRunTitle: '{provider} 直接运行 {count} 个',
    addWorkspaces: '选择要添加的项目文件夹',
    pickWorkspace: '选择工作文件夹',
    attentionTitle: '需要你的确认',
    attentionBody: '{provider} · {title}',
    completionTitle: '任务已完成',
    completionFallback: 'AI 任务已完成。',
    phonePushDone: '{provider} 已完成',
    phonePushWaiting: '{provider} 需要确认',
    phonePushDoneBody: '工作已完成。',
    phonePushWaitingBody: '正在等待你的回答。',
    terminalHostReconnecting: '正在自动恢复终端连接。',
    terminalHostReconnected: '终端连接已恢复。',
    terminalHostReconnectFailed: '终端连接恢复延迟，将自动重试：{reason}',
    updateActiveTitle: '中断正在运行的任务并更新吗？',
    updateActiveMessage: '仍有 {terminalCount} 个终端任务和 {runCount} 个直接运行任务。',
    updateActiveDetail: '继续后将完全关闭 Whitebox 及终端连接程序，安装新版本并重新启动。受管理的终端任务会分离并继续运行，但直接运行的任务会停止，更新后可能需要重新启动。',
    updateLater: '稍后',
    updateNow: '更新并重新启动',
    updateForceTitle: '强制结束终端任务并更新吗？',
    updateForceMessage: '无法完成终端清理。',
    updateForceDetail: '中断正在运行的终端任务并重试终止。未保存的工作可能丢失。确认程序已停止后将安装新版本并重新启动。\n\n{reason}',
    updateForceNow: '强制结束任务并更新',
    updateCancellationGuardTitle: '正在确认更新助手已停止',
    updateCancellationGuardMessage: '现在请不要退出 Whitebox。',
    updateCancellationGuardDetail: '请保持应用打开至少 60 秒，然后再试一次更新。',
    updateCancellationGuardConfirm: '确定',
  },
};
let lastSnapshot = {
  generatedAt: new Date().toISOString(),
  sessions: [],
  automations: [],
  tmux: { generatedAt: new Date().toISOString(), available: false, status: '확인 중', distros: [], summary: { distros: 0, sessions: 0, windows: 0, panes: 0, aiPanes: 0, linked: 0 } },
  summary: {
    providers: providerList().map(provider => ({ ...provider, installed: false, sessions: 0, active: 0, waiting: 0, subagents: 0, usage: blankUsage() })),
    totals: { sessions: 0, active: 0, waiting: 0, subagents: 0, usage: blankUsage() },
  },
};

const isolatedTestInstance = process.env.WHITEBOX_TEST_INSTANCE === '1';
const SHARED_STATE = resolveSharedState(APP_IDENTITY, { env: process.env, home: os.homedir(), userDataPath: runtimeUserDataPath });
const { bridgeHome } = SHARED_STATE;
const singleInstance = isolatedTestInstance || app.requestSingleInstanceLock();
let interimProfileGuardRequest = null;
if (!singleInstance) app.quit();
else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  // Start acquiring the interim Whitebox profile singleton before Electron is
  // ready. No Session or BrowserWindow is touched until this lease resolves.
  interimProfileGuardRequest = acquireInterimProfileGuard({
    currentPath: brandUserData.currentPath,
    runtimePath: runtimeUserDataPath,
    executable: process.execPath,
    helper: path.join(__dirname, 'src', 'interimProfileGuardProcess.js'),
    onActivate: () => showMainWindow(),
    onLost: error => {
      reportRecoverableError('interim-profile-guard-lost', error);
      setImmediate(() => { if (!isQuitting) app.quit(); });
    },
  });
  // The promise is awaited as the first whenReady action below. Attach a
  // handler now so a very early helper failure is never reported as unhandled.
  void interimProfileGuardRequest.catch(() => {});
}

function userFile(name) {
  return path.join(runtimeUserDataPath, name);
}

const appearance = () => readAppearance(userFile('appearance.json'));
const readAppearanceTheme = () => appearance().theme;
const glassState = (look = appearance().look) => ({ platform: process.platform, look, reducedTransparency: nativeTheme.prefersReducedTransparency === true });

// A window that macOS made opaque stays so: made clear later, it keeps old pixels. Only one that
// was created with glass is switched; another shows the glass look on a solid background.
let mainWindowTakesGlass = false;
// The system draws the window's glass, and menus and message boxes with it, light or dark. That
// follows the page while the look is on: the chosen theme, or the system's when that is the
// choice. Every other look leaves it alone.
function syncSystemGlass(now) {
  const source = windowGlass(glassState(now.look)) && !now.system ? now.theme : 'system';
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
}
function syncAppearance() {
  const now = appearance(), glass = glassState(now.look), colors = windowColors(now);
  syncSystemGlass(now);
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindowTakesGlass) syncWindowGlass(mainWindow, glass, colors.background);
    else mainWindow.setBackgroundColor(colors.background);
    syncMainWindowChrome(mainWindow, process.platform, now.theme, colors);
  }
  terminalWindowsInstance?.syncAppearance();
}

// The page says at every start whether it follows the system; the file has it only for glass.
let appearanceFollowsSystem = null;
function saveAppearance(change) {
  try {
    writeAppearance(userFile('appearance.json'), { ...appearance(), ...(appearanceFollowsSystem === null ? {} : { system: appearanceFollowsSystem }), ...change });
  } catch (error) {
    reportRecoverableError('appearance-save', error);
  }
}

function setAppearanceTheme(value, system) {
  const theme = value === 'light' ? 'light' : 'dark';
  if (typeof system === 'boolean') appearanceFollowsSystem = system;
  saveAppearance({ theme });
  syncAppearance();
  return { theme };
}

// `through`: the desktop shows in the open window. `restart`: it will, from the next start.
function setAppearanceLook(value) {
  const before = appearance();
  const change = { look: value?.look === 'glass' ? 'glass' : 'classic', colors: value?.colors || before.colors };
  if (change.look !== before.look || change.colors !== before.colors) { saveAppearance(change); syncAppearance(); }
  const wanted = windowGlass(glassState(change.look));
  return { look: change.look, through: wanted && mainWindowTakesGlass, restart: wanted && !mainWindowTakesGlass };
}

function mainText(key, values = {}) {
  const source = MAIN_COPY[appLocale]?.[key] || MAIN_COPY[DEFAULT_LOCALE][key] || key;
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), source);
}

function shellQuote(value) {
  return `'${String(value || '').replace(/'/g, `'"'"'`)}'`;
}

function writeBridgeLauncher({ directory, command, script }) {
  fs.mkdirSync(directory, { recursive: true });
  if (process.platform === 'win32') {
    const launcher = path.join(directory, `${command}.cmd`);
    const sourceMarker = app.isPackaged ? '' : 'set "WHITEBOX_SOURCE_LAUNCHER=1"\r\n';
    const content = `@echo off\r\n${sourceMarker}${SHARED_STATE.launcherPrefix}set "ELECTRON_RUN_AS_NODE=1"\r\n"${process.execPath}" "${script}" %*\r\n`;
    fs.writeFileSync(launcher, content, 'utf8');
    return launcher;
  }
  const launcher = path.join(directory, command);
  const sourceMarker = app.isPackaged ? '' : 'WHITEBOX_SOURCE_LAUNCHER=1 ';
  const content = `#!/bin/sh\n${sourceMarker}${SHARED_STATE.launcherPrefix}ELECTRON_RUN_AS_NODE=1 exec ${shellQuote(process.execPath)} ${shellQuote(script)} "$@"\n`;
  fs.writeFileSync(launcher, content, { encoding: 'utf8', mode: 0o755 });
  fs.chmodSync(launcher, 0o755);
  return launcher;
}

function installBridgeLauncher(home = bridgeHome) {
  const directory = path.join(home, '.whitebox', 'bin');
  const script = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'bin', 'whitebox.js')
    : path.join(__dirname, 'bin', 'whitebox.js');
  const launcher = writeBridgeLauncher({ directory, command: 'whitebox', script });
  require('./bin/panel-provider').install({ directory, runtime: process.execPath, script: path.join(path.dirname(script), 'panel-provider.js') });
  // Codex has no per-session hook flag; the guard is a no-op outside Whitebox PTYs.
  if (SHARED_STATE.installsCliHooks) try {
    require('./src/terminalGuardHookInstaller').installCodexTerminalGuard({ home, nodeExecutable: process.execPath, scriptPath: path.join(path.dirname(script), 'terminal-guard-hook.js') });
  } catch (error) { reportRecoverableError('terminal-guard-hook:codex', error); }
  return {
    path: launcher,
    directory,
    commandPrefix: process.platform === 'win32' ? `& "${launcher}"` : shellQuote(launcher),
    simpleCommand: 'whitebox',
  };
}

function listWorkspaces() {
  return readWorkspaces(userFile('workspaces.json'));
}

function claudeProfileVisibility() {
  claudeProfileVisibilityStore ||= new ClaudeProfileVisibilityStore(
    userFile('claude-profile-visibility.json'),
    error => reportRecoverableError('claude-profile-visibility-load', error),
  );
  return claudeProfileVisibilityStore;
}

function isProviderVisible(providerId) {
  return providerVisibilityStore ? providerVisibilityStore.isVisible(providerId) : true;
}

function loadProviderVisibility() {
  providerVisibilityStore = new ProviderVisibilityStore(
    userFile('provider-visibility.json'),
    providerList().map(provider => provider.id),
    error => reportRecoverableError('provider-visibility-load', error),
  );
  return providerVisibilityStore.load();
}

function saveProviderVisibility(value = {}) {
  if (!providerVisibilityStore) loadProviderVisibility();
  const saved = providerVisibilityStore.save(value);
  for (const request of attentionHookServer?.getPendingRequests?.() || []) {
    if (!isProviderVisible(request.provider)) attentionHookServer.resolve(request.key, { action: 'none' });
  }
  updateBackgroundTrayMenu();
  reconcileAttentionActivations();
  sendSnapshot(visibleSnapshotSessions(lastSnapshot));
  return saved;
}

function visibleSnapshotSessions(snapshot = lastSnapshot) {
  const sourceSettings = sourcePluginSettingsStore?.snapshot() || { enabledPluginIds: [] };
  const hiddenDesktopIds = new Set();
  let sessions = (snapshot.sessions || []).map(session => cmuxMembership?.project(session) || session).filter(session => {
    if (session.cmux && !isSourcePluginEnabled(sourceSettings, 'builtin.cmux')) { hiddenDesktopIds.add(session.id); return false; }
    if (runner?.isQuestionnaireSession(session)) { hiddenDesktopIds.add(session.id); return false; }
    if (session.sourcePluginId) return isSourcePluginEnabled(sourceSettings, session.sourcePluginId);
    if (!isProviderVisible(session.provider)) return false;
    const desktopPluginId = desktopSourcePluginId(session.clientKind);
    if (desktopPluginId && !isSourcePluginEnabled(sourceSettings, desktopPluginId)) {
      hiddenDesktopIds.add(session.id);
      return false;
    }
    return true;
  });
  // Children of a hidden desktop session would otherwise resurface as orphan
  // root cards; hide the whole subtree along with it.
  let pruned = hiddenDesktopIds.size > 0;
  while (pruned) {
    pruned = false;
    sessions = sessions.filter(session => {
      if (!session.parentId || !hiddenDesktopIds.has(session.parentId)) return true;
      hiddenDesktopIds.add(session.id);
      pruned = true;
      return false;
    });
  }
  return {
    ...snapshot,
    sessions: backgroundQuestionnaire ? sessions.map(session => backgroundQuestionnaire.project(session)) : sessions,
    summary: summaryForSessions(snapshot.summary, sessions),
  };
}

function saveWorkspaces(items) {
  return writeWorkspaces(userFile('workspaces.json'), items);
}

function listWslDistros(force = false) {
  if (process.platform === 'darwin') return Promise.resolve(['macOS']);
  if (process.platform !== 'win32') return Promise.resolve(['로컬']);
  const now = Date.now();
  if (!force && wslDistroCache.checkedAt && now - wslDistroCache.checkedAt < WSL_DISTRO_CACHE_MS) {
    return Promise.resolve([...wslDistroCache.values]);
  }
  if (wslDistroCache.pending) return wslDistroCache.pending;
  const pending = new Promise(resolve => {
    execFile('wsl.exe', ['--list', '--quiet'], {
      encoding: 'buffer',
      windowsHide: true,
      timeout: 5_000,
      maxBuffer: 256 * 1024,
    }, (error, stdout) => {
      if (error) {
        reportRecoverableError('wsl-distro-list', error);
        wslDistroCache = { checkedAt: Date.now(), values: [], pending: null };
        resolve([]);
        return;
      }
      const values = normalizeWslList(stdout);
      wslDistroCache = { checkedAt: Date.now(), values, pending: null };
      resolve([...values]);
    });
  });
  wslDistroCache.pending = pending;
  return pending;
}

function hydratePlatformPath() {
  if (process.platform !== 'darwin') return;
  process.env.PATH = macPathEntries(os.homedir(), process.env.PATH).join(path.delimiter);
}

function reportAgentRunnerCleanupErrors(operation, result) {
  for (const item of result && Array.isArray(result.errors) ? result.errors : []) {
    reportRecoverableError(`${operation}:${item.runId || 'unknown-run'}`, new Error(item.error || '알 수 없는 종료 오류'));
  }
  return result;
}

function activateUpdateHelperCancellationGuard() {
  updateHelperCancellationGuardUntil = Math.max(
    updateHelperCancellationGuardUntil,
    Date.now() + UPDATE_HELPER_CANCELLATION_GUARD_MS,
  );
}

function updateHelperCancellationGuardActive() {
  return process.platform === 'win32'
    && !systemSessionEnding
    && Date.now() < updateHelperCancellationGuardUntil;
}

function showUpdateHelperCancellationGuard() {
  if (updateHelperCancellationNoticePending) return;
  updateHelperCancellationNoticePending = true;
  const options = {
    type: 'warning',
    title: mainText('updateCancellationGuardTitle'),
    message: mainText('updateCancellationGuardMessage'),
    detail: mainText('updateCancellationGuardDetail'),
    buttons: [mainText('updateCancellationGuardConfirm')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const prompt = mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options);
  Promise.resolve(prompt)
    .catch(error => reportRecoverableError('update-helper-cancellation-guard-dialog', error))
    .finally(() => { updateHelperCancellationNoticePending = false; });
}

function preventQuitDuringUpdateHelperCancellation(event) {
  if (!updateHelperCancellationGuardActive()) return false;
  if (event && typeof event.preventDefault === 'function') event.preventDefault();
  isQuitting = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
  showUpdateHelperCancellationGuard();
  return true;
}

function requireAgentRunnerUpdateShutdown(result) {
  const errors = result && Array.isArray(result.errors) ? result.errors : [];
  reportAgentRunnerCleanupErrors('update-agent-runner', result);
  if (!errors.length) return result;
  const error = new Error(`업데이트 전에 직접 실행 작업의 종료를 확인하지 못했습니다. Whitebox를 다시 시작한 뒤 재시도해 주세요. (${errors.map(item => item.error || '알 수 없는 종료 오류').join('; ')})`);
  error.code = 'UPDATE_AGENT_RUNNER_SHUTDOWN_UNCONFIRMED';
  error.failures = errors;
  throw error;
}

function persistDirectRunsForWindowsSessionEnd() {
  systemSessionEnding = true;
  isQuitting = true;
  if (!runner) return;
  try {
    reportAgentRunnerCleanupErrors('windows-session-end-checkpoint', runner.prepareForSystemShutdown());
  } catch (error) {
    reportRecoverableError('windows-session-end-checkpoint', error);
  }
  try {
    Promise.resolve(runner.dispose()).then(
      result => reportAgentRunnerCleanupErrors('windows-session-end-cleanup', result),
      error => reportRecoverableError('windows-session-end-cleanup', error),
    );
  } catch (error) {
    reportRecoverableError('windows-session-end-cleanup', error);
  }
}

function createWindow() {
  rendererBootstrapped = false;
  const look = appearance(), colors = windowColors(look);
  syncSystemGlass(look);
  terminalWindowsInstance?.resume();
  const brandWindowIcon = nativeImage.createFromPath(BRAND_WINDOW_ICON_PATH);
  mainWindowTakesGlass = windowGlass(glassState(look.look));
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 980,
    minWidth: 360,
    minHeight: 520,
    title: 'Whitebox · AI 작업 도우미',
    icon: brandWindowIcon.isEmpty() ? BRAND_ICON_PATH : brandWindowIcon,
    backgroundColor: colors.background,
    ...mainWindowChrome(process.platform, look.theme, colors),
    ...windowGlassOptions(glassState(look.look)),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Terminal completion polling must continue when another app covers this
      // window; otherwise a finished answer can remain waiting until focus returns.
      backgroundThrottling: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  bindWindowNavigation(mainWindow);
  applyCompletionBadge({ app, window: mainWindow, nativeImage }, terminalCompletions.count);
  mainWindow.webContents.on('did-start-loading', () => {
    rendererBootstrapped = false;
    attentionActivationCoordinator?.rendererUnavailable();
  });
  if (!brandWindowIcon.isEmpty() && typeof mainWindow.setIcon === 'function') mainWindow.setIcon(brandWindowIcon);
  if (process.platform === 'win32' && typeof mainWindow.setAppDetails === 'function') {
    const relaunchCommand = app.isPackaged
      ? `"${process.execPath}"`
      : `"${process.execPath}" "${app.getAppPath()}"`;
    mainWindow.setAppDetails({
      appId: APP_IDENTITY.windowsAppUserModelId,
      appIconPath: app.isPackaged ? process.execPath : BRAND_WINDOWS_ICON_PATH,
      appIconIndex: 0,
      relaunchCommand,
      relaunchDisplayName: APP_IDENTITY.displayName,
    });
  }
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // A link the page opens (a terminal's ⌘/Ctrl-click on a URL) goes to the
  // default browser; the app itself never opens a window for it.
  mainWindow.webContents.setWindowOpenHandler(openLinkInBrowser);
  const allowedUrl = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
  mainWindow.webContents.on('will-navigate', (event, url) => { if (url !== allowedUrl) event.preventDefault(); });
  const showWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    if (pendingUpdateRelaunch) mainWindow.showInactive();
    else { mainWindow.show(); mainWindow.focus(); }
  };
  const showFallback = setTimeout(showWindow, 2_000);
  mainWindow.once('ready-to-show', () => {
    clearTimeout(showFallback);
    showWindow();
  });
  mainWindow.on('close', event => {
    if (preventQuitDuringUpdateHelperCancellation(event)) return;
    if (isQuitting || !backgroundWorkloadCount()) return;
    event.preventDefault();
    mainWindow.hide();
    ensureBackgroundTray();
  });
  if (process.platform === 'win32') {
    mainWindow.on('query-session-end', persistDirectRunsForWindowsSessionEnd);
    mainWindow.on('session-end', persistDirectRunsForWindowsSessionEnd);
  }
  mainWindow.on('closed', () => {
    clearTimeout(showFallback);
    mainWindow = null;
    // The pulled-out windows belong to the workspace: they close with it and
    // open again where they were when it comes back.
    terminalWindowsInstance?.closeAll();
    trayPopover?.release();
  });
}

function backgroundTerminalSessions() {
  if (!terminalManager) return [];
  return terminalManager.list().filter(session => !session.transient && (
    session.status === 'running'
    || session.status === 'starting'
    || session.status === 'detached'
  ));
}

function backgroundAgentRuns() {
  return runner ? runner.listActive() : [];
}

function backgroundWorkloadCount() {
  return backgroundTerminalSessions().length + backgroundAgentRuns().length;
}

function visibleTerminalSessions(sessions) {
  return (sessions || []).filter(session => !session.transient && (session.type !== 'agent' || isProviderVisible(session.provider)));
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function quitFromTray() {
  isQuitting = true;
  app.quit();
}

function backgroundTrayMenu() {
  const count = backgroundWorkloadCount();
  return Menu.buildFromTemplate([
    { label: mainText('trayOpen'), click: showMainWindow },
    { label: mainText('traySessions', { count }), enabled: false },
    { type: 'separator' },
    { label: mainText('trayQuit'), click: quitFromTray },
  ]);
}

// Linux tray hosts often deliver no click events, so the native menu stays the
// tray's entry point there; macOS and Windows open the popover instead.
function trayUsesPopover() {
  return process.platform === 'darwin' || process.platform === 'win32';
}

const TRAY_POPOVER_ITEM_LIMIT = 3;

function trayProviderName(provider) {
  const value = String(provider || '').toLowerCase();
  if (value === 'claude') return 'Claude';
  if (value === 'codex') return 'Codex';
  return value ? value[0].toUpperCase() + value.slice(1) : '';
}

function trayPopoverState() {
  const terminals = backgroundTerminalSessions();
  const runs = backgroundAgentRuns();
  const total = terminals.length + runs.length;
  // Direct runs carry no title of their own, so they collapse into one row per
  // provider instead of repeating the same label.
  const runsByProvider = new Map();
  for (const run of runs) {
    const provider = String(run.provider || '');
    runsByProvider.set(provider, (runsByProvider.get(provider) || 0) + 1);
  }
  const runItems = [...runsByProvider].map(([provider, count]) => ({
    id: `runs:${provider}`,
    kind: 'run',
    provider,
    count,
    title: mainText('trayPopoverRunTitle', { provider: trayProviderName(provider), count }).trim(),
    meta: '',
    updatedAt: '',
  }));
  const terminalItems = terminals
    .slice()
    .sort((left, right) => (Date.parse(right.updatedAt || '') || 0) - (Date.parse(left.updatedAt || '') || 0))
    .map(session => ({
      id: `terminal:${session.id}`,
      kind: 'terminal',
      provider: String(session.provider || ''),
      count: 1,
      title: String(session.title || '').trim() || path.basename(String(session.cwd || '')) || 'Terminal',
      meta: session.cwd ? path.basename(String(session.cwd)) : '',
      updatedAt: String(session.updatedAt || ''),
    }));
  // Direct runs come first: they are what quitting would stop.
  const items = [...runItems, ...terminalItems].slice(0, TRAY_POPOVER_ITEM_LIMIT);
  const more = Math.max(0, total - items.reduce((sum, item) => sum + item.count, 0));
  return {
    locale: appLocale,
    theme: readAppearanceTheme(),
    terminals: terminals.length,
    runs: runs.length,
    items,
    more,
    copy: {
      summary: mainText('traySessions', { count: total }),
      terminalsLabel: mainText('trayPopoverTerminals'),
      terminalsNote: mainText('trayPopoverTerminalsNote'),
      runsLabel: mainText('trayPopoverRuns'),
      runsNote: mainText('trayPopoverRunsNote'),
      unit: mainText('trayPopoverUnit'),
      recent: mainText('trayPopoverRecent'),
      recentCount: mainText('trayPopoverRecentCount', { count: total }),
      more: mainText('trayPopoverMore', { count: more }),
      open: mainText('trayOpen'),
      quit: mainText('trayPopoverQuit'),
      quitHint: runs.length
        ? mainText('trayPopoverQuitHintRuns', { count: runs.length })
        : mainText('trayPopoverQuitHintKeep'),
      confirmTitle: mainText('trayPopoverConfirmTitle'),
      confirmKeep: mainText('trayPopoverConfirmKeep', { count: terminals.length }),
      confirmStop: mainText('trayPopoverConfirmStop', { count: runs.length }),
      cancel: mainText('trayPopoverCancel'),
      confirmQuit: mainText('trayPopoverConfirmQuit'),
      tagTerminal: mainText('trayPopoverTerminals'),
      tagRun: mainText('trayPopoverRuns'),
    },
  };
}

function ensureTrayPopover() {
  if (trayPopover) return trayPopover;
  trayPopover = new TrayPopover({
    BrowserWindow,
    screen,
    preloadPath: path.join(__dirname, 'src', 'trayPopoverPreload.js'),
    htmlPath: path.join(__dirname, 'renderer', 'tray-popover.html'),
    getState: trayPopoverState,
    onOpenMain: showMainWindow,
    onQuit: quitFromTray,
    onError: (error, detail) => reportRecoverableError(`tray-popover:${detail?.phase || 'runtime'}`, error),
  });
  return trayPopover;
}

function toggleTrayPopover(bounds, position) {
  if (!backgroundTray || isQuitting) return;
  let shown = false;
  try {
    shown = ensureTrayPopover().toggle({ trayBounds: bounds || backgroundTray.getBounds(), point: position || null });
  } catch (error) {
    reportRecoverableError('tray-popover', error);
  }
  // The native menu still offers open and quit when the popover cannot open.
  if (!shown && backgroundTray) backgroundTray.popUpContextMenu(backgroundTrayMenu());
}

function updateBackgroundTrayMenu() {
  if (!backgroundTray) return;
  const count = backgroundWorkloadCount();
  backgroundTray.setToolTip(devTitle(APP_IDENTITY, mainText('trayTooltip', { count })));
  if (trayUsesPopover()) trayPopover?.refresh();
  else backgroundTray.setContextMenu(backgroundTrayMenu());
}

function installApplicationMenu() {
  const template = applicationMenuTemplate({ platform: process.platform, closeLabel: mainText('closeWindow'),
    closeWindow: win => closeFocusedWindow(win || BrowserWindow.getFocusedWindow(), {
      dismissPopup: target => Boolean(attentionPopupManager?.dismissWindow(target)),
    }) });
  if (template) Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// The brand PNG is 1024px. A tray draws images at their own point size, so the
// macOS menu bar showed a huge, cropped icon. Shrink it to the bar size and add
// a 2x copy for Retina screens.
function trayIconImage(source) {
  if (!source || source.isEmpty()) return source;
  const size = process.platform === 'darwin' ? 18 : 16;
  const icon = source.resize({ width: size, height: size, quality: 'best' });
  const retina = source.resize({ width: size * 2, height: size * 2, quality: 'best' });
  icon.addRepresentation({ scaleFactor: 2, width: size * 2, height: size * 2, buffer: retina.toPNG() });
  return icon;
}

async function ensureBackgroundTray() {
  if (backgroundTray || isQuitting) return backgroundTray;
  try {
    let icon = trayIconImage(nativeImage.createFromPath(BRAND_ICON_PATH));
    if (icon.isEmpty()) icon = await app.getFileIcon(process.execPath, { size: 'small' });
    if (isQuitting || backgroundTray) return backgroundTray;
    backgroundTray = new Tray(icon);
    if (trayUsesPopover()) {
      backgroundTray.on('click', (_event, bounds, position) => toggleTrayPopover(bounds, position));
      backgroundTray.on('right-click', (_event, bounds) => toggleTrayPopover(bounds, null));
      backgroundTray.on('double-click', () => {
        trayPopover?.hide();
        showMainWindow();
      });
    } else {
      backgroundTray.on('click', showMainWindow);
      backgroundTray.on('double-click', showMainWindow);
    }
    updateBackgroundTrayMenu();
  } catch (error) {
    reportRecoverableError('background-tray', error);
  }
  return backgroundTray;
}

function trustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || !event || !event.sender || event.sender.id !== mainWindow.webContents.id) return false;
  const senderUrl = event.senderFrame && event.senderFrame.url || event.sender.getURL();
  try {
    const senderPath = path.resolve(fileURLToPath(senderUrl));
    const allowedPath = path.resolve(__dirname, 'renderer', 'index.html');
    if (process.platform === 'win32') return senderPath.toLowerCase() === allowedPath.toLowerCase();
    return senderPath === allowedPath;
  } catch {
    return false;
  }
}

// The terminal a pulled-out terminal window shows, when the request comes
// from one of those windows and its own page.
function terminalWindowSender(event) {
  if (!terminalWindowsInstance || !event?.sender) return '';
  const id = terminalWindowsInstance.owner(event.sender);
  if (!id) return '';
  const senderUrl = event.senderFrame && event.senderFrame.url || event.sender.getURL();
  try {
    const senderPath = path.resolve(fileURLToPath(senderUrl));
    const allowedPath = path.resolve(__dirname, 'renderer', 'detached.html');
    const same = process.platform === 'win32' ? senderPath.toLowerCase() === allowedPath.toLowerCase() : senderPath === allowedPath;
    return same ? id : '';
  } catch {
    return '';
  }
}

// The main window, or the window of that one terminal (any terminal's window
// when no id is named, for the inventory).
function requireTerminalSender(event, id) {
  if (trustedSender(event)) return 'main';
  const owned = terminalWindowSender(event);
  if (owned && (id === undefined || String(id || '') === owned)) return owned;
  throw new Error('안전을 위해 이 명령창 요청을 차단했습니다.');
}

function requireTrustedSender(event) {
  if (!trustedSender(event)) throw new Error('안전을 위해 이 명령창 요청을 차단했습니다.');
}

let terminalConversationReader = null;
// The transcripts each terminal's AI has written (src/terminalLogHistory.js).
let terminalLogs = null;
// Which chats went on with another Claude account (src/claudeAccountSwitch.js).
let accountSwitchStore = null;
function claudeAccountSwitches() {
  if (!accountSwitchStore) accountSwitchStore = new (require('./src/accountSwitchStore').AccountSwitchStore)({ file: userFile('claude-account-switches.json'),
    onChange: records => monitorWorker?.postMessage({ type: 'account-switches', records }) });
  return accountSwitchStore;
}
function terminalLogHistory() {
  if (!terminalLogs) terminalLogs = new (require('./src/terminalLogHistory').TerminalLogHistory)({ file: userFile('terminal-logs.json') });
  return terminalLogs;
}
function terminalConversation() {
  if (!terminalConversationReader) terminalConversationReader = new (require('./src/terminalConversation').TerminalConversation)({
    manager: () => terminalManager, monitor: terminalReview.monitor, completion: terminalReview.completion, logs: terminalLogHistory(), switches: () => claudeAccountSwitches().finished(),
  });
  return terminalConversationReader;
}

// The "/" list of a chat composer: this terminal's AI, its Claude folder
// (claude-ubion keeps its own skills and plugins) and the project's commands.
async function slashCommandsFor(id, provider, providerPid) {
  if (!['claude', 'codex'].includes(provider)) return [];
  const session = terminalManager && typeof id === 'string' ? await terminalManager.get(id, false) : null;
  let claudeDir;
  if (provider === 'claude' && Number.isSafeInteger(providerPid) && providerPid > 0) {
    claudeDir = require('./src/claudeHomes').claudeHomes().find(dir => fs.existsSync(path.join(dir, 'sessions', `${providerPid}.json`)));
  }
  return require('./src/slashCommandCatalog').listSlashCommands({ provider, cwd: session?.cwd || '', ...(claudeDir ? { claudeDir } : {}) });
}

// What a pulled-out terminal window may ask for: the start-up facts
// (platform) and its chat. A request about a terminal must name the window's
// own terminal; collaboration only for the chat's own operations on it.
const ANY_TERMINAL_WINDOW = Symbol('any terminal window');
const ownTerminal = payload => String(payload?.id || '');
const TERMINAL_WINDOW_CHANNELS = new Map([
  ['app:bootstrap', () => ANY_TERMINAL_WINDOW],
  ['terminals:conversation', ownTerminal],
  ['terminals:conversation-older', ownTerminal],
  ['terminals:conversation-detail', ownTerminal],
  ['terminals:slash-commands', ownTerminal],
  ['terminals:collaboration', payload => (/^chat-(send|respond|stop|code|code-policy|code-lines|cancel|settings?|account-(plan|switch|back|reopen))$/.test(String(payload?.operation || '')) ? String(payload?.targetId || '') : null)],
  ['terminals:chat-attachment', () => ANY_TERMINAL_WINDOW],
  ['providers:usage', () => ANY_TERMINAL_WINDOW],
  ['attention:hook-questions', () => ANY_TERMINAL_WINDOW],
  ['attention:hook-answer', () => ANY_TERMINAL_WINDOW],
  ['clipboard:write', () => ANY_TERMINAL_WINDOW],
  ['external:open', () => ANY_TERMINAL_WINDOW],
]);
function handleTrusted(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trustedSender(event)) {
      const scope = TERMINAL_WINDOW_CHANNELS.get(channel);
      const id = scope ? scope(args[0]) : null;
      if (id === null || id === '') requireTrustedSender(event);
      else requireTerminalSender(event, id === ANY_TERMINAL_WINDOW ? undefined : id);
    }
    return handler(...args);
  });
}

// The phone page (Settings › Remote): served on the Tailscale address only.
// WHITEBOX_PHONE_WEB_HOST lets tests bind a loopback address instead.
const phoneTrashRequests = new Map();
function requestPhoneTrash({ action, id, creationId, deletedAt, panelId }) {
  let provider;
  if (action === 'move') {
    const group = terminalCollaboration?.groups.get(panelId);
    const member = group?.members.find(item => item.id === id && item.creationId === creationId);
    if (!member || !['claude', 'codex'].includes(member.provider)) throw new Error('The chat changed. Refresh the list and try again.');
    provider = member.provider;
  }
  if (phoneTrashRequests.size >= 16) throw new Error('Whitebox is busy. Try again in a moment.');
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const finish = (error, value) => {
      clearTimeout(timer);
      phoneTrashRequests.delete(requestId);
      if (error) reject(new Error(error));
      else resolve(value);
    };
    const timer = setTimeout(() => finish('Whitebox did not confirm the operation. Refresh the list to check its result.'), 15_000);
    phoneTrashRequests.set(requestId, finish);
    if (!sendMainWindow('phone:trash-request', { requestId, action, id, creationId, deletedAt, provider })) {
      finish('Open Whitebox on the computer and try again.');
    }
  });
}

function startPhoneWeb() {
  if (phoneWeb) return;
  const directory = userFile('terminal-collaboration');
  const loopback = /^(127\.\d+\.\d+\.\d+|::1)$/.test(process.env.WHITEBOX_PHONE_WEB_HOST || '') ? process.env.WHITEBOX_PHONE_WEB_HOST : '';
  const { PhoneWeb, PhoneWebStore, PORT } = require('./src/phoneWeb');
  const { PhonePush, PhonePushStore, PhoneAlerts } = require('./src/phonePush');
  const push = new PhonePush({ store: new PhonePushStore(userFile('phone-push.json')), log: error => reportRecoverableError('phone-push', error) });
  const request = (method, params) => require('./bin/panel-control').request(method, params, { directory });
  const collaboration = () => {
    if (!terminalCollaboration) throw new Error('Whitebox is not ready yet.');
    return terminalCollaboration;
  };
  phoneWeb = new PhoneWeb({
    tailscale: new (require('./src/tailscale').Tailscale)(),
    request,
    trash: requestPhoneTrash,
    // The same transcript, guarded send and stop as a desktop chat pane.
    chat: {
      async read({ surfaceId, revision, from = '' }) {
        const live = terminalManager && await terminalManager.get(surfaceId, false);
        if (!live || live.status !== 'running') return { available: false, reason: 'session' };
        const [conversation, screen] = await Promise.all([
          terminalConversation().read({ id: surfaceId, creationId: live.creationId, revision, limit: 150, from }),
          request('remote.read', { surface_id: surfaceId, lines: 30 }).catch(() => null),
        ]);
        const state = screen?.state || '';
        // A running AI with no log yet (a fresh Claude, an idle Codex) can still
        // be written to: the phone needs its identity, which the panel knows.
        const member = [...(terminalCollaboration?.groups?.values() || [])].flatMap(group => group.members).find(item => item.id === surfaceId && item.creationId === live.creationId);
        const identity = !conversation.available && conversation.reason === 'log' && member?.providerPid > 0 && ['claude', 'codex'].includes(member.provider)
          ? { provider: member.provider, providerPid: member.providerPid } : {};
        // A dialog with choices (Claude's folder trust, a permission prompt) is
        // answered by choice, read from the frame chat-respond checks: a menu
        // without numbers takes arrows, so number keys cannot pick its rows.
        const frame = terminalCollaboration?.frames?.get(surfaceId);
        const dialog = frame?.creationId === live.creationId ? require('./renderer/terminal-prompt').detectChatPrompt(frame.text) : null;
        // A multi-select page ticks a row per press and goes on with "next" (Tab).
        const prompt = dialog?.choices?.length && ['menu', 'choice', 'codex-edit-approval'].includes(dialog.kind)
          ? { fingerprint: dialog.fingerprint, multi: dialog.multi === true, choices: dialog.choices.map(choice => ({ id: choice.id, label: choice.label, current: choice.current === true,
            ...(typeof choice.checked === 'boolean' ? { checked: choice.checked } : {}), ...(choice.next ? { next: true } : {}) })) } : null;
        // An AI's question is shown as the screen's own words; the phone answers with keys.
        const waiting = state === 'waiting' || Boolean(prompt);
        // Work the AI left running on its own (helper AIs, background commands,
        // monitors): shown as such on the phone, not as "작업 중". A slow panel
        // refresh leaves the last look in place for up to a minute; dropping it
        // after 15 s made the card come and go.
        const fresh = member && Math.abs(Date.now() - (Number(terminalCollaboration?.activityAt?.get(member.id)) || 0)) < 60000;
        const background = (fresh && Array.isArray(member.activity?.background?.items) ? member.activity.background.items : [])
          .filter(item => item && typeof item.label === 'string' && ['running', 'waiting'].includes(item.state)).slice(0, 6)
          .map(item => ({ kind: ['agent', 'command', 'monitor'].includes(item.kind) ? item.kind : 'command', label: String(item.label).slice(0, 200), startedAt: item.startedAt || null }));
        // A question Whitebox's question hook holds is not on the screen yet: it is answered here, as in the popup.
        const hookQuestion = heldQuestionFor(member);
        const held = hookQuestion ? { key: hookQuestion.key, questions: hookQuestion.questions.map(({ header, question, multiSelect, options }) => ({ header, question, multiSelect, options })) } : null;
        return { ...conversation, ...identity, creationId: live.creationId, state: waiting || held ? 'waiting' : state,
          question: waiting ? String(screen?.text || frame?.text || '') : '', prompt, held,
          background, backgroundCount: fresh ? Math.max(background.length, Number(member.activity?.background?.count) || 0) : 0 };
      },
      // Earlier rows, back to the first conversation in the terminal.
      async older({ surfaceId, cursor }) {
        const live = terminalManager && await terminalManager.get(surfaceId, false);
        if (!live) return { messages: [], older: null, reason: 'session' };
        return terminalConversation().older({ id: surfaceId, creationId: live.creationId, cursor, limit: 150 });
      },
      // The whole of one tool or thinking row, when the phone opens it.
      async detail({ surfaceId, rowId }) {
        const live = terminalManager && await terminalManager.get(surfaceId, false);
        if (!live) return { available: false, reason: 'session' };
        return terminalConversation().detail({ id: surfaceId, creationId: live.creationId, rowId });
      },
      send: payload => collaboration().chatSend(payload),
      create: payload => collaboration().remoteCreate(payload),
      commands: ({ surfaceId, provider, providerPid }) => slashCommandsFor(surfaceId, provider, providerPid),
      stop: payload => collaboration().chatStop(payload),
      respond: payload => collaboration().chatRespond(payload),
      // Only the question held for that terminal's own conversation.
      async answer({ targetId, targetCreationId, key, answers }) {
        const member = [...(terminalCollaboration?.groups?.values() || [])].flatMap(group => group.members).find(item => item.id === targetId && item.creationId === targetCreationId);
        if (!member || heldQuestionFor(member)?.key !== key) throw new Error('이 질문은 이미 답했거나 사라졌어요.');
        return answerHookQuestion({ key, answers });
      },
      // A file attached on the phone goes where a desktop attachment does.
      attach: payload => require('./src/chatAttachments').saveChatAttachment(userFile('chat-attachments'), payload),
    },
    root: __dirname,
    store: new PhoneWebStore(userFile('phone-web.json')),
    push,
    port: Number(process.env.WHITEBOX_PHONE_WEB_PORT) || SHARED_STATE.phonePort || PORT,
    bindHost: loopback,
    log: error => reportRecoverableError('phone-web', error),
  });
  phoneAlerts = new PhoneAlerts({
    push,
    // Only while the phone page is on; a chat open on the phone is not notified.
    enabled: () => Boolean(phoneWeb?.enabled),
    viewing: id => Boolean(phoneWeb?.viewing(id)),
    summary: async member => {
      const result = await terminalConversation().read({ id: member.id, creationId: member.creationId, revision: '' });
      return [...(result?.messages || [])].reverse().find(message => message.role === 'assistant')?.text || '';
    },
    text: (key, values) => mainText(key, values),
    log: error => reportRecoverableError('phone-push', error),
  });
  phoneWeb.on('change', () => sendTerminal('phone:status', phoneWebStatus()));
  phoneWeb.start().catch(error => reportRecoverableError('phone-web', error));
}

// An AI's question that Whitebox's own question hook holds (the popup): a chat
// pane and the phone show it and answer it the same way the popup does.
function heldHookQuestions() {
  return [...hookAttentionRequests.values()]
    .filter(request => request.kind === 'question' && attentionHookServer?.pending?.has(request.key))
    .slice(0, 20)
    .map(request => ({ key: request.key, provider: request.provider, sessionId: request.sessionId, agentId: request.agentId || '',
      questions: request.questions.map(question => ({ id: question.id, header: question.header, question: question.question, multiSelect: question.multiSelect,
        options: question.options.map(option => ({ label: option.label, description: option.description })) })) }));
}
function answerHookQuestion(payload) {
  const key = typeof payload?.key === 'string' ? payload.key : '';
  const request = hookAttentionRequests.get(key);
  if (!request || request.kind !== 'question') throw new Error('이 질문은 이미 답했거나 사라졌어요.');
  const answers = {};
  for (const question of request.questions) {
    const value = payload.answers?.[question.question];
    const text = (Array.isArray(value) ? value : [value]).map(item => popupText(item, 512)).filter(Boolean).join(', ');
    if (text) answers[question.question] = text;
  }
  if (Object.keys(answers).length !== request.questions.length) throw new Error('모든 질문에 답해 주세요.');
  if (!attentionHookServer?.resolve(key, { action: 'answer', answers })) throw new Error('이 질문은 이미 답했거나 사라졌어요.');
  return { ok: true };
}
// The held question of one terminal's own conversation (the desktop chat's match).
function heldQuestionFor(member) {
  const conversation = member?.activity?.sessionId || member?.activity?.conversationId;
  return conversation ? heldHookQuestions().find(item => item.provider === member.provider && item.sessionId === conversation) || null : null;
}

function phoneWebStatus() {
  if (!phoneWeb) return { available: false };
  const status = phoneWeb.status();
  let qr = '';
  if (status.url) {
    try {
      const code = require('qrcode-generator')(0, 'M');
      code.addData(status.url);
      code.make();
      qr = code.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
    } catch {}
  }
  return { available: true, ...status, qr };
}

// Only web addresses leave the app for the browser (not file:, custom schemes, javascript:).
function webLink(value) {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : '';
  } catch { return ''; }
}
function openLinkInBrowser({ url } = {}) {
  const link = webLink(url);
  if (link) setImmediate(() => shell.openExternal(link).catch(error => reportRecoverableError('open-link', error)));
  return { action: 'deny' };
}

function sendMainWindow(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed() || !rendererBootstrapped) return false;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return false;
  try { contents.send(channel, payload); return true; } catch (error) { reportRecoverableError(`ipc-send:${channel}`, error); return false; }
}

function sendTerminal(channel, payload) {
  terminalWindowsInstance?.send(channel, payload);
  // PTY output can arrive many times per second. During a renderer reload the
  // BrowserWindow may still exist while its frame is already disposed; trying
  // every send then floods diagnostics and blocks useful terminal work. The
  // renderer rehydrates from TerminalManager replay after markRendererReady.
  if (!mainWindow || mainWindow.isDestroyed() || !rendererBootstrapped) return;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return;
  try { mainWindow.webContents.send(channel, payload); } catch (error) { reportRecoverableError(`ipc-send:${channel}`, error); }
}

function registerTerminalWindowIpc() {
  const text = (value, limit = 200) => String(value || '').slice(0, limit);
  const point = value => (value && Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y)) ? { x: Number(value.x), y: Number(value.y) } : null);
  // From the workspace.
  handleTrusted('terminal-window:open', (id, options = {}) => {
    const result = terminalWindows().open(text(id), { title: text(options?.title), point: point(options?.point), size: options?.size });
    terminalWindows().setTitle(text(id), text(options?.title));
    const window = terminalWindows().windowFor(text(id));
    window?.webContents.once('did-finish-load', () => window.isDestroyed() || window.webContents.send('detached:title', { title: text(options?.title), color: text(options?.color, 40) }));
    return result;
  });
  handleTrusted('terminal-window:close', id => terminalWindows().close(text(id)));
  handleTrusted('terminal-window:list', () => ({ open: [...terminalWindows().windows].filter(([, item]) => !item.preview).map(([id]) => id), saved: terminalWindows().list() }));
  // A picture of a pane while it is dragged: the main window's own pixels.
  handleTrusted('terminal-window:snapshot', async rect => {
    if (!mainWindow || mainWindow.isDestroyed()) return '';
    const content = mainWindow.getContentBounds();
    const x = Math.max(0, Math.round(Number(rect?.x) || 0)), y = Math.max(0, Math.round(Number(rect?.y) || 0));
    const width = Math.min(content.width - x, Math.round(Number(rect?.width) || 0)), height = Math.min(content.height - y, Math.round(Number(rect?.height) || 0));
    if (!(width > 20 && height > 20)) return '';
    const image = await mainWindow.webContents.capturePage({ x, y, width, height });
    if (image.isEmpty()) return '';
    const fitted = image.getSize().width > 1000 ? image.resize({ width: 1000 }) : image;
    return `data:image/jpeg;base64,${fitted.toJPEG(82).toString('base64')}`;
  });
  const picture = value => (typeof value === 'string' && value.startsWith('data:image/jpeg;base64,') && value.length < 4_000_000 ? value : '');
  const size = value => (value && Number.isFinite(Number(value.width)) && Number.isFinite(Number(value.height)) ? { width: Number(value.width), height: Number(value.height) } : null);
  // Tearing a pane off: the window is made near the edge and follows the pointer outside.
  handleTrusted('terminal-window:prepare', (id, options = {}) => terminalWindows().prepare(text(id), { title: text(options?.title), size: size(options?.size), snapshot: picture(options?.snapshot), color: text(options?.color, 40) }));
  ipcMain.on('terminal-window:tear-move', (event, id, value) => { if (trustedSender(event)) terminalWindows().tearMove(text(id), point(value)); });
  handleTrusted('terminal-window:tear-hide', id => terminalWindows().tearHide(text(id)));
  handleTrusted('terminal-window:tear-cancel', id => terminalWindows().tearCancel(text(id)));
  // The workspace tells a window what it knows of its terminal's AI and chat.
  handleTrusted('terminal-window:state', (id, state) => terminalWindows().sendState(text(id), state && typeof state === 'object' ? state : {}));
  handleTrusted('terminal-window:sync-done', requestId => { terminalWindowSyncs.get(text(requestId, 40))?.(); return true; });
  handleTrusted('terminal-window:title', (id, options = {}) => {
    const window = terminalWindows().windowFor(text(id));
    if (!window) return false;
    window.setTitle(text(options?.title) || 'Terminal');
    window.webContents.send('detached:title', { title: text(options?.title), color: text(options?.color, 40) });
    return true;
  });
  handleTrusted('terminal-window:drop-result', (requestId, docked) => {
    terminalWindowDrops.get(text(requestId, 40))?.(docked === true);
    return true;
  });
  // From a terminal window, about itself.
  ipcMain.handle('terminal-window:drag-start', (event, value) => terminalWindows().dragStart(requireTerminalSender(event, terminalWindowSender(event) || '\u0000'), point(value)));
  ipcMain.on('terminal-window:drag-move', (event, value) => {
    const id = terminalWindowSender(event);
    if (id) terminalWindows().dragMove(id, point(value));
  });
  ipcMain.handle('terminal-window:drag-end', (event, value, cancelled) => terminalWindows().dragEnd(requireTerminalSender(event, terminalWindowSender(event) || '\u0000'), point(value), cancelled === true));
  ipcMain.handle('terminal-window:toggle-maximize', event => terminalWindows().toggleMaximize(requireTerminalSender(event, terminalWindowSender(event) || '\u0000')));
  ipcMain.handle('terminal-window:pin', (event, value) => terminalWindows().setPinned(requireTerminalSender(event, terminalWindowSender(event) || '\u0000'), value === true));
  // A window's chat: messages still on their way, and the view the person chose.
  ipcMain.on('terminal-window:chat-jobs', (event, value) => {
    const id = terminalWindowSender(event);
    if (!id) return;
    const pending = (Array.isArray(value?.pending) ? value.pending : []).slice(0, 50).filter(job => job && job.targetId === id)
      .map(job => ({ id: text(job.id, 100), targetId: id, targetCreationId: text(job.targetCreationId, 100), targetProviderPid: Number.isSafeInteger(job.targetProviderPid) ? job.targetProviderPid : 0, targetProvider: text(job.targetProvider, 20) }));
    sendMainWindow('terminal-window:chat-jobs', { id, pending, busy: value?.busy === true });
  });
  ipcMain.on('terminal-window:mode', (event, mode) => {
    const id = terminalWindowSender(event);
    if (id) sendMainWindow('terminal-window:mode', { id, mode: mode === 'chat' ? 'chat' : 'terminal' });
  });
  // The chat wants main's view of the screen to be newer than now.
  ipcMain.handle('terminal-window:fresh-sync', event => {
    requireTerminalSender(event, terminalWindowSender(event) || '\u0000');
    return new Promise(resolve => {
      const requestId = `sync:${++terminalWindowDropSequence}`;
      const timer = setTimeout(() => { terminalWindowSyncs.delete(requestId); resolve(false); }, 6_000);
      terminalWindowSyncs.set(requestId, () => { clearTimeout(timer); terminalWindowSyncs.delete(requestId); resolve(true); });
      if (!sendMainWindow('terminal-window:sync-request', { requestId })) terminalWindowSyncs.get(requestId)?.();
    });
  });
}

function terminalPromptResolutionKey(payload = {}) {
  return [payload.sessionId, payload.terminalId, payload.fingerprint]
    .map(value => popupText(value, 1_000))
    .join('\u0000');
}

function flushTerminalPromptResolutions() {
  if (!mainWindow || mainWindow.isDestroyed() || !rendererBootstrapped) return false;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return false;
  for (const [key, payload] of [...pendingTerminalPromptResolutions]) {
    try {
      contents.send('agents:terminal-prompt-resolved', payload);
      pendingTerminalPromptResolutions.delete(key);
    } catch (error) {
      reportRecoverableError('ipc-send:agents:terminal-prompt-resolved', error);
      return false;
    }
  }
  return true;
}

function publishTerminalPromptResolution(payload = {}) {
  const normalized = {
    sessionId: popupText(payload.sessionId, 512),
    terminalId: popupText(payload.terminalId, 512),
    targetId: popupText(payload.targetId, 512),
    fingerprint: popupText(payload.fingerprint, 1_000),
    choiceId: popupText(payload.choiceId, 120),
    requiresText: payload.requiresText === true,
  };
  const key = terminalPromptResolutionKey(normalized);
  if (!normalized.sessionId || !normalized.terminalId || !normalized.targetId || !normalized.fingerprint || !key) return false;
  pendingTerminalPromptResolutions.set(key, normalized);
  while (pendingTerminalPromptResolutions.size > 48) {
    pendingTerminalPromptResolutions.delete(pendingTerminalPromptResolutions.keys().next().value);
  }
  return flushTerminalPromptResolutions();
}

function refreshMonitor() {
  if (monitorWorker) monitorWorker.postMessage({ type: 'scan' });
}

function sendSnapshot(snapshot) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.webContents.send('agents:snapshot', snapshot); } catch (error) { reportRecoverableError('ipc-send:agents:snapshot', error); }
}

function rejectPendingDetails() {
  for (const pending of pendingDetails.values()) pending.resolve(null);
  pendingDetails.clear();
}

function sendMonitorError(error) {
  const message = error && error.message || String(error || 'Unknown monitor worker error');
  reportRecoverableError('monitor-worker', error);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('agents:monitor-error', message);
}

function scheduleMonitorWorkerRestart() {
  if (isQuitting || demoCapture || monitorWorkerRestartTimer || !monitorWorkerConfig) return;
  const delay = Math.min(30_000, 1_000 * (2 ** Math.min(monitorWorkerRestartAttempts, 5)));
  monitorWorkerRestartAttempts += 1;
  monitorWorkerRestartTimer = setTimeout(() => {
    monitorWorkerRestartTimer = null;
    startMonitorWorker();
  }, delay);
}

function persistInferredTerminalBindings(bindings) {
  const requested = Array.isArray(bindings) ? bindings : [];
  if (!requested.length) return Promise.resolve({ failedSessionIds: [], boundSessionIds: [] });
  if (!terminalManager || typeof terminalManager.bindAgentSession !== 'function') {
    return Promise.resolve({
      failedSessionIds: requested.map(binding => String(binding?.sessionId || '')).filter(Boolean),
      boundSessionIds: [],
    });
  }
  const attempts = [];
  for (const binding of requested) {
    const terminalId = String(binding?.terminalId || '');
    const sessionId = String(binding?.sessionId || '');
    const promptFingerprint = String(binding?.promptFingerprint || '');
    const forkSourceSessionId = String(binding?.forkSourceSessionId || '');
    const forkSourceSignature = String(binding?.forkSourceSignature || '');
    const forkAdoption = Boolean(forkSourceSessionId && forkSourceSignature);
    if (!terminalId || !sessionId || (!promptFingerprint && !forkAdoption)) {
      attempts.push(Promise.resolve({ ok: false, sessionId }));
      continue;
    }
    const key = `${terminalId}\u0000${sessionId}\u0000${promptFingerprint}\u0000${forkSourceSessionId}\u0000${forkSourceSignature}`;
    const existing = pendingTerminalBindings.get(key);
    if (existing) {
      attempts.push(existing);
      continue;
    }
    const attempt = Promise.resolve()
      .then(() => terminalManager.bindAgentSession(terminalId, binding))
      .then(() => ({ ok: true, sessionId }), error => {
        reportRecoverableError('terminal-inferred-binding', error);
        return { ok: false, sessionId };
      })
      .finally(() => {
        if (pendingTerminalBindings.get(key) === attempt) pendingTerminalBindings.delete(key);
      });
    pendingTerminalBindings.set(key, attempt);
    attempts.push(attempt);
  }
  return Promise.all(attempts).then(results => ({
    failedSessionIds: [...new Set(results.filter(result => !result.ok).map(result => result.sessionId).filter(Boolean))],
    boundSessionIds: [...new Set(results.filter(result => result.ok).map(result => result.sessionId).filter(Boolean))],
  }));
}

function cmuxObservedSessions() {
  return (cmuxClient.entries || []).filter(entry => entry.currentSessionId)
    .map(entry => ({ provider: entry.currentSessionId.split(':')[0], sessionId: entry.currentSessionId }));
}

function startMonitorWorker() {
  if (isQuitting || demoCapture || !monitorWorkerConfig) return null;
  const worker = new Worker(path.join(__dirname, 'src', 'monitorWorker.js'), {
    workerData: { ...monitorWorkerConfig, bridges: bridgePresence(), cmuxSessions: cmuxObservedSessions(), accountSwitches: claudeAccountSwitches().finished() },
    // A runaway monitor heap ends in ERR_WORKER_OUT_OF_MEMORY; the error/exit
    // handlers below report it and restart the worker with backoff.
    resourceLimits: { maxOldGenerationSizeMb: 1024 },
  });
  monitorWorker = worker;
  worker.on('message', message => {
    if (message && message.type === 'snapshot-fresh') {
      // Apply only to the exact published snapshot this worker re-verified;
      // a newer snapshot still being bound must not inherit the timestamp.
      if (monitorWorker === worker) lastSnapshot = refreshedSnapshot(lastSnapshot, message);
      return;
    }
    if (message && message.type === 'snapshot') {
      monitorWorkerRestartAttempts = 0;
      const revision = ++monitorSnapshotRevision;
      persistInferredTerminalBindings(message.bridgeBindings).then(bindingResult => {
        // The state event emitted by bindAgentSession reaches the renderer
        // before its RPC response. Publish only the newest monitor snapshot
        // after that response so drawer auto-mount cannot race ahead and spawn
        // a duplicate resume PTY. If one binding fails, hide only that unsafe
        // canonical card for this scan; unrelated sessions and their rebuilt
        // summary must continue updating.
        if (revision !== monitorSnapshotRevision || monitorWorker !== worker) return;
        const guardedForkSessionIds = (message.forkBindingGuardSessionIds || [])
          .map(value => String(value || ''))
          .filter(Boolean);
        // A live provisional fork has no provider-returned child identity.
        // Its lineage guard therefore wins even if an unrelated normal bridge
        // happened to bind the same transcript during this scan.
        const hiddenSessionIds = [...new Set([
          ...(bindingResult.failedSessionIds || []),
          ...guardedForkSessionIds,
        ])];
        lastSnapshot = snapshotWithoutSessions(message.snapshot, hiddenSessionIds, availability);
        cmuxMembership?.update(cmuxMembership.groups, lastSnapshot.sessions || []);
        backgroundQuestionnaire?.observe(visibleSnapshotSessions(lastSnapshot).sessions);
        const snapshot = visibleSnapshotSessions(lastSnapshot);
        attentionNotifier.sync(snapshot);
        reconcileAttentionActivations();
        sendSnapshot(snapshot);
      }).catch(error => reportRecoverableError('monitor-snapshot-binding', error));
    }
    if (message && message.type === 'detail-result') {
      const pending = pendingDetails.get(message.requestId);
      if (pending) {
        pendingDetails.delete(message.requestId);
        pending.resolve(message.session);
      }
    }
    if (message && message.type === 'recoverable-error') {
      reportRecoverableError(message.scope || 'monitor-worker-recoverable', new Error(String(message.message || 'Source plugin monitor error')));
    }
  });
  worker.once('error', error => {
    worker.__whiteboxErrorReported = true;
    if (monitorWorker === worker) monitorWorker = null;
    rejectPendingDetails();
    sendMonitorError(error);
    scheduleMonitorWorkerRestart();
  });
  worker.once('exit', code => {
    if (monitorWorker === worker) monitorWorker = null;
    if (isQuitting || worker.__whiteboxIntentionalRestart) return;
    if (code !== 0 && !worker.__whiteboxErrorReported) sendMonitorError(new Error(`Monitor worker exited with code ${code}.`));
    rejectPendingDetails();
    scheduleMonitorWorkerRestart();
  });
  return worker;
}

function questionnairePreferences() {
  if (!questionnairePreferenceStore) {
    questionnairePreferenceStore = new QuestionnairePreferenceStore(userFile('questionnaire-preference.json'), {
      onError: error => reportRecoverableError('questionnaire-preference', error),
    });
    questionnairePreferenceStore.load();
  }
  return questionnairePreferenceStore;
}

function saveQuestionnairePreference(value) {
  const saved = questionnairePreferences().save(value);
  backgroundQuestionnaire?.setEnabled(false);
  return saved;
}

function loadAttentionPopupPreference() {
  attentionPopupPreferenceStore = new AttentionPopupPreferenceStore(
    userFile('attention-popup.json'),
    { onError: error => reportRecoverableError('attention-popup-preference-load', error) },
  );
  return attentionPopupPreferenceStore.load();
}

function attentionPopupPreferenceSnapshot() {
  const preference = attentionPopupPreferenceStore
    ? attentionPopupPreferenceStore.snapshot()
    : { enabled: true };
  return {
    ...preference,
    hookStatus: attentionHookStatus.status,
    hookDetail: attentionHookStatus.detail,
  };
}

function popupText(value, limit = 1_000) {
  return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, limit);
}

function popupProviderLabel(providerId) {
  return providerList().find(provider => provider.id === providerId)?.label || popupText(providerId, 80) || 'AI';
}

function sessionForAttention(sessionId, provider = '', agentId = '') {
  const internalId = popupText(sessionId, 512);
  const fallbackIds = [...new Set([
    popupText(agentId, 512),
    internalId,
  ].filter(Boolean))];
  const normalizedProvider = popupText(provider, 80).toLowerCase();
  const sessions = (lastSnapshot.sessions || []).filter(session => (
    !normalizedProvider || String(session.provider || '').toLowerCase() === normalizedProvider
  ));
  const internalMatches = internalId
    ? sessions.filter(session => String(session.id || '') === internalId)
    : [];
  if (internalMatches.length === 1) return internalMatches[0];
  if (internalMatches.length > 1) return null;
  const fallbackMatches = sessions.filter(session => fallbackIds.some(id => (
    String(session.id || '') === id || String(session.externalId || '') === id
  )));
  return fallbackMatches.length === 1 ? fallbackMatches[0] : null;
}

function popupOwnerSession(session) {
  const visited = new Set();
  while (session?.parentId && !visited.has(session.id)) {
    visited.add(session.id);
    const parent = (lastSnapshot.sessions || []).find(item => item.id === session.parentId);
    if (!parent) break;
    session = parent;
  }
  return session;
}

function popupTerminalSession(session) {
  const owner = popupOwnerSession(session);
  if (!owner) return null;
  const runtimeIds = new Set((owner.runtimePresence || [])
    .filter(item => item.kind === 'bridge').map(item => item.terminalId).filter(Boolean));
  const matches = (terminalManager?.list?.() || []).filter(terminal => (
    terminal.type === 'agent' && terminal.status === 'running'
    && terminal.provider === owner.provider
    && (terminal.bridgeId === owner.id || runtimeIds.has(terminal.id))
  ));
  return matches.length === 1 ? matches[0] : null;
}

function popupSessionCopy(session, provider = '', requestCwd = '') {
  const owner = popupOwnerSession(session);
  const projectSession = session?.workspaceRoots?.length ? session : owner || session;
  return {
    provider: popupProviderLabel(session?.provider || provider),
    ...attentionProject(projectSession, {
      requestCwd,
      terminalCwd: popupTerminalSession(session)?.cwd || '',
      workspaces: listWorkspaces(),
    }),
  };
}

function popupSessionMeta(session, fallbackId = '') {
  const identity = popupText(session?.externalId || fallbackId, 512)
    .replace(/^[^:]+:/u, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  const tag = identity ? `#${identity.slice(-6)}` : '';
  return tag;
}

function popupAlwaysAllowLabel(scope = '') {
  const value = popupText(scope, 400);
  if (appLocale === 'ko') return value ? `항상 허용 \`${value}\`` : '항상 허용';
  if (appLocale === 'zh-CN') return value ? `始终允许 \`${value}\`` : '始终允许';
  return value ? `Always allow \`${value}\`` : 'Always allow';
}

function hookPopupRequest(request) {
  const session = sessionForAttention(request.sessionId, request.provider, request.agentId);
  const displaySessionId = session?.id || request.agentId || request.sessionId;
  const base = {
    id: request.key,
    requestId: request.requestId || request.key,
    sessionId: displaySessionId,
    locale: appLocale,
    createdAt: request.createdAt,
    title: popupText(request.title, 180),
    detail: popupText(request.detail, 8_000),
    meta: popupSessionMeta(session, request.agentId || request.sessionId),
    ...popupSessionCopy(session, request.provider, request.cwd),
    context: {
      kind: 'hook', hookKey: request.key, sessionId: displaySessionId,
      rawSessionId: request.sessionId, agentId: request.agentId || '', provider: request.provider,
    },
  };
  if (request.kind === 'question') {
    return {
      ...base,
      type: 'question',
      body: popupText(request.detail, 2_000),
      questions: (request.questions || []).map(question => ({
        ...question,
        allowOther: true,
      })),
      submitLabel: appLocale === 'ko' ? '답변 보내기' : appLocale === 'zh-CN' ? '发送回答' : 'Send answer',
      canDeny: true,
      denyLabel: appLocale === 'ko' ? '거부' : appLocale === 'zh-CN' ? '拒绝' : 'Deny',
      openMain: true,
      openMainLabel: appLocale === 'ko' ? '터미널로 이동' : appLocale === 'zh-CN' ? '转到终端' : 'Go to terminal',
      dismissible: false,
    };
  }
  return {
    ...base,
    type: 'permission',
    title: appLocale === 'ko' ? '권한 요청' : appLocale === 'zh-CN' ? '权限请求' : 'Permission request',
    body: '',
    toolLabel: popupText(request.toolName, 100),
    permissionSuggestions: (Array.isArray(request.permissionSuggestions) ? request.permissionSuggestions : [])
      .slice(0, 20)
      .map(suggestion => ({
        id: popupText(suggestion?.id, 240),
        label: popupAlwaysAllowLabel(suggestion?.label),
        description: popupText(suggestion?.description, 1_000),
      }))
      .filter(suggestion => suggestion.id),
    allowLabel: appLocale === 'ko' ? '허용' : appLocale === 'zh-CN' ? '允许' : 'Allow',
    denyLabel: appLocale === 'ko' ? '거부' : appLocale === 'zh-CN' ? '拒绝' : 'Deny',
    openMain: true,
    openMainLabel: appLocale === 'ko' ? '터미널로 이동' : appLocale === 'zh-CN' ? '转到终端' : 'Go to terminal',
    dismissible: false,
  };
}

function terminalPromptKey(sessionId, targetId, fingerprint) {
  return `${popupText(sessionId, 512)}:${popupText(targetId, 512)}:${popupText(fingerprint, 1_000)}`;
}

function terminalPromptDismissalKey(sessionId, targetId) {
  return `${popupText(sessionId, 512)}\u0000${popupText(targetId, 512)}`;
}

function isWorkspaceAttentionTerminal(terminal, identity = {}) {
  return Boolean(terminal && ['shell', 'powershell', 'cmd'].includes(terminal.type)
    && !terminal.transient && terminal.status === 'running' && terminal.backend === 'direct'
    && String(terminal.creationId || '').startsWith('workspace:')
    && terminal.creationId === identity.creationId && terminal.pid === identity.pid
    && Number.isSafeInteger(terminal.pid) && terminal.pid > 0);
}

function normalizeTerminalAttentionPrompts(value) {
  const requests = Array.isArray(value) ? value.slice(0, 48) : [];
  const normalized = new Map();
  const observedTargets = new Set();
  for (const raw of requests) {
    const sessionId = popupText(raw?.sessionId, 512);
    const fingerprint = popupText(raw?.fingerprint, 1_000);
    const targetId = popupText(raw?.target?.id, 512);
    const terminalId = popupText(raw?.target?.terminalId, 512);
    const session = (lastSnapshot.sessions || []).find(item => String(item.id || '') === sessionId);
    if (raw?.target?.kind !== 'terminal' || !targetId || targetId !== terminalId || !fingerprint) continue;
    const terminal = terminalManager?.list?.().find(item => String(item.id || '') === terminalId);
    const workspaceTerminal = sessionId === terminalId && isWorkspaceAttentionTerminal(terminal, raw);
    if (!workspaceTerminal && (!session || session.parentId || !isProviderVisible(session.provider)
      || !terminal || terminal.type !== 'agent' || terminal.status !== 'running'
      || terminal.backend !== 'direct' || terminal.conversationBound !== true
      || String(terminal.bridgeId || '') !== sessionId
      || String(terminal.provider || '').toLowerCase() !== String(session.provider || '').toLowerCase())) continue;
    const dismissalKey = terminalPromptDismissalKey(sessionId, targetId);
    observedTargets.add(dismissalKey);
    const dismissedFingerprint = terminalAttentionDismissals.get(dismissalKey);
    if (dismissedFingerprint === fingerprint) continue;
    if (dismissedFingerprint) terminalAttentionDismissals.delete(dismissalKey);
    const choices = (Array.isArray(raw?.choices) ? raw.choices : []).slice(0, 8).map(choice => ({
      id: popupText(choice?.id, 120),
      label: popupText(choice?.label, 180),
      tone: choice?.tone === 'approve' ? 'allow'
        : choice?.tone === 'remember' ? 'primary'
          : choice?.tone === 'reject' ? 'deny'
            : ['allow', 'deny', 'primary', 'neutral'].includes(choice?.tone) ? choice.tone : 'neutral',
    })).filter(choice => choice.id && choice.label);
    if (!choices.length) continue;
    const id = terminalPromptKey(sessionId, targetId, fingerprint);
    normalized.set(id, {
      id,
      type: 'terminal-approval',
      locale: appLocale,
      sessionId,
      terminalId,
      title: popupText(raw?.title, 180) || '터미널 승인 요청',
      body: popupText(raw?.question, 1_000),
      detail: popupText(raw?.detail, 4_000),
      choices,
      ...(workspaceTerminal ? {
        provider: popupProviderLabel('codex'),
        ...attentionProject(null, { terminalCwd: terminal.cwd, workspaces: listWorkspaces() }),
      } : popupSessionCopy(session)),
      context: { kind: 'terminal', promptId: id, sessionId, terminalId, targetId, fingerprint,
        ...(workspaceTerminal ? { workspaceTerminal: true, creationId: terminal.creationId, pid: terminal.pid, provider: 'codex' } : {}) },
    });
  }
  for (const key of terminalAttentionDismissals.keys()) {
    if (!observedTargets.has(key)) terminalAttentionDismissals.delete(key);
  }
  return normalized;
}

function syncTerminalAttentionPrompts(value = []) {
  terminalAttentionPrompts = normalizeTerminalAttentionPrompts(value);
  reconcileAttentionActivations();
  return { ok: true, count: terminalAttentionPrompts.size };
}

function structuredRequestDetail(requests = []) {
  return requests.map(request => {
    const options = (request.options || []).map(option => option.label).filter(Boolean);
    return `${request.header ? `${request.header}\n` : ''}${request.question || ''}${options.length ? `\n${options.join(' · ')}` : ''}`;
  }).filter(Boolean).join('\n\n').slice(0, 8_000);
}

function snapshotPopupRequests() {
  const hookSessions = new Set([...hookAttentionRequests.values()].flatMap(request => {
    const session = sessionForAttention(request.sessionId, request.provider, request.agentId);
    const identities = request.agentId
      ? [request.agentId, session?.id, session?.externalId]
      : [request.sessionId, session?.id, session?.externalId];
    const semanticKind = request.kind === 'question' ? 'input' : 'approval';
    return identities.filter(Boolean).map(value => `${request.provider}:${value}:${semanticKind}`);
  }));
  const requests = [];
  for (const session of lastSnapshot.sessions || []) {
    if (session.parentId || !isProviderVisible(session.provider)) continue;
    const attention = session.attention || {};
    if (!attention.required || attention.source !== 'input-tool') continue;
    const semanticKind = attention.source === 'input-tool' ? 'input' : 'approval';
    if (hookSessions.has(`${session.provider}:${String(session.id || '')}:${semanticKind}`)
      || hookSessions.has(`${session.provider}:${String(session.externalId || '')}:${semanticKind}`)) continue;
    const responseRequests = Array.isArray(session.responseIntent?.requests) ? session.responseIntent.requests : [];
    const callGroups = new Map();
    for (const request of responseRequests) {
      const callId = popupText(request?.callId, 240) || popupText(attention.requestId, 240) || 'input';
      if (!callGroups.has(callId)) callGroups.set(callId, []);
      callGroups.get(callId).push(request);
    }
    if (attention.source === 'input-tool') {
      const ids = callGroups.size
        ? [...callGroups.keys()]
        : popupText(attention.requestId, 240).split('|').map(value => value.trim()).filter(Boolean);
      for (const callId of ids.length ? ids : ['input']) {
        const structured = callGroups.get(callId) || [];
        requests.push({
          id: `${session.id}:input:${callId}`,
          type: 'input',
          locale: appLocale,
          sessionId: session.id,
          requestId: callId,
          title: appLocale === 'ko' ? 'AI에 입력이 필요합니다' : appLocale === 'zh-CN' ? 'AI 需要输入' : 'AI needs input',
          body: popupText(structured[0]?.question || attention.summary || session.responseIntent?.requestText, 1_000),
          detail: structuredRequestDetail(structured),
          openMain: true,
          openMainLabel: appLocale === 'ko' ? 'Whitebox에서 답하기' : appLocale === 'zh-CN' ? '在 Whitebox 中回答' : 'Answer in Whitebox',
          createdAt: attention.requestedAt,
          ...popupSessionCopy(session),
          context: { kind: 'snapshot', sessionId: session.id, attentionSource: 'input-tool' },
        });
      }
      continue;
    }
  }
  return requests;
}

function attentionActivationRecord(source, popupRequest, hookRequest = null) {
  const context = popupRequest?.context || {};
  const providerHint = popupText(hookRequest?.provider || context.provider || '', 80).toLowerCase();
  const rawSessionId = popupText(hookRequest?.sessionId || context.rawSessionId || popupRequest?.sessionId, 512);
  const agentId = popupText(hookRequest?.agentId || context.agentId, 512);
  const session = sessionForAttention(
    popupRequest?.sessionId || rawSessionId,
    providerHint,
    agentId,
  );
  const provider = popupText(session?.provider || providerHint, 80).toLowerCase();
  if (!provider || !isProviderVisible(provider)) return null;
  const sessionIdentity = popupText(agentId || session?.externalId || rawSessionId || session?.id, 512);
  if (!sessionIdentity) return null;
  const semanticKind = source === 'terminal'
    ? 'terminal'
    : (popupRequest?.type === 'question' || context.attentionSource === 'input-tool') ? 'input' : 'approval';
  const requestIdentity = source === 'hook'
    ? popupText(hookRequest?.requestIdExplicit ? hookRequest.requestId : hookRequest?.key, 512)
    : popupText(popupRequest?.requestId || popupRequest?.id, 1_000);
  if (!requestIdentity) return null;
  const digest = crypto.createHash('sha256').update(JSON.stringify([
    provider,
    sessionIdentity,
    semanticKind,
    requestIdentity,
  ])).digest('hex').slice(0, 40);
  return {
    activationId: `attention:${provider}:${semanticKind}:${digest}`,
    source,
    provider,
    sessionId: popupText(session?.id || popupRequest?.sessionId || agentId || rawSessionId, 512),
    rawSessionId,
    agentId,
    targetId: popupText(context.targetId, 512),
    terminalId: popupText(popupRequest?.terminalId || context.terminalId, 512),
    requestId: requestIdentity,
    semanticKind,
    preservePopupFocus: false,
    event: 'attention',
    createdAt: popupRequest?.createdAt || hookRequest?.createdAt || '',
  };
}

function attentionActivationHandoffKey(value = {}) {
  const provider = popupText(value.provider, 80).toLowerCase();
  const mapped = sessionForAttention(value.rawSessionId || value.sessionId, provider, value.agentId);
  const identity = popupText(value.agentId || mapped?.externalId || value.rawSessionId || value.sessionId, 512);
  const kind = popupText(value.semanticKind, 80);
  return provider && identity && kind ? `${provider}\u0000${identity}\u0000${kind}` : '';
}

function pruneAttentionActivationHandoffs(now = Date.now()) {
  for (const [key, expiresAt] of attentionActivationHandoffs) {
    if (expiresAt <= now) attentionActivationHandoffs.delete(key);
  }
}

function reconcileAttentionActivations() {
  pruneAttentionActivationHandoffs();
  const hookRows = [...hookAttentionRequests.values()].map(request => ({
    request,
    popup: hookPopupRequest(request),
  }));
  const terminalRows = [...terminalAttentionPrompts.values()];
  const snapshotRows = snapshotPopupRequests().filter(popup => {
    const activation = attentionActivationRecord('snapshot', popup);
    const handoffKey = attentionActivationHandoffKey(activation || {});
    return !handoffKey || Number(attentionActivationHandoffs.get(handoffKey) || 0) <= Date.now();
  });
  if (attentionActivationCoordinator) {
    const activations = new Map();
    for (const popup of snapshotRows) {
      const activation = attentionActivationRecord('snapshot', popup);
      if (activation) activations.set(activation.activationId, activation);
    }
    for (const popup of terminalRows) {
      const activation = attentionActivationRecord('terminal', popup);
      if (activation) activations.set(activation.activationId, activation);
    }
    for (const row of hookRows) {
      const activation = attentionActivationRecord('hook', row.popup, row.request);
      if (activation) activations.set(activation.activationId, activation);
    }
    // Interactive popups own responses while enabled; opening the PTY would release their hooks.
    attentionActivationCoordinator.reconcile(attentionPopupPreferenceStore?.getEnabled() ? [] : [...activations.values()]);
  }
  attentionPopupManager?.reconcile('hook', hookRows.map(row => row.popup));
  attentionPopupManager?.reconcile('terminal', terminalRows);
  attentionPopupManager?.reconcile('snapshot', snapshotRows);
}

async function respondToTerminalAttention(request, decision, callback = {}) {
  const context = callback.context || {};
  const pending = terminalAttentionPrompts.get(String(context.promptId || ''));
  if (!pending || decision.action !== 'choice') throw new Error('현재 승인 요청을 찾을 수 없습니다.');
  const session = (lastSnapshot.sessions || []).find(item => String(item.id || '') === pending.sessionId);
  const terminal = terminalManager ? await terminalManager.get(pending.terminalId, true) : null;
  const workspaceTerminal = context.workspaceTerminal === true
    && pending.sessionId === pending.terminalId && isWorkspaceAttentionTerminal(terminal, context);
  if (!workspaceTerminal && (context.workspaceTerminal === true || !session || !terminal || terminal.type !== 'agent' || terminal.status !== 'running'
    || terminal.backend !== 'direct' || terminal.conversationBound !== true
    || String(terminal.bridgeId || '') !== String(session.id || '')
    || String(terminal.provider || '').toLowerCase() !== String(session.provider || '').toLowerCase())) {
    terminalAttentionPrompts.delete(pending.id);
    reconcileAttentionActivations();
    throw new Error('승인 요청의 실제 AI 명령창 연결이 더 이상 유효하지 않습니다.');
  }
  const detected = require('./renderer/terminal-prompt').detectPendingPrompt(terminal.replay);
  if (!detected || detected.fingerprint !== context.fingerprint) {
    terminalAttentionPrompts.delete(pending.id);
    reconcileAttentionActivations();
    throw new Error('승인 요청이 이미 바뀌었거나 해결되었습니다.');
  }
  const selected = detected.choices?.find(choice => choice.id === decision.choiceId);
  if (!selected) throw new Error('선택할 수 없는 승인 응답입니다.');
  const deliveryId = `attention:${crypto.createHash('sha256').update(JSON.stringify([
    pending.sessionId,
    pending.terminalId,
    terminal.creationId,
    terminal.pid,
    context.fingerprint,
    selected.id,
  ])).digest('hex')}`;
  await Promise.resolve(terminalManager.respond(pending.terminalId, selected.key, {
    deliveryId,
    expectedOutputSequence: terminal.outputSequence,
  }));
  terminalAttentionDismissals.set(
    terminalPromptDismissalKey(pending.sessionId, context.targetId),
    context.fingerprint,
  );
  terminalAttentionPrompts.delete(pending.id);
  reconcileAttentionActivations();
  publishTerminalPromptResolution({
    sessionId: pending.sessionId,
    terminalId: pending.terminalId,
    targetId: context.targetId,
    fingerprint: context.fingerprint,
    choiceId: selected.id,
    requiresText: selected.requiresText === true,
  });
  return { ok: true };
}

async function handleAttentionPopupDecision(request, decision, callback = {}) {
  const context = callback.context || {};
  if (context.kind === 'hook') {
    const pending = hookAttentionRequests.get(String(context.hookKey || ''));
    let resolvedDecision = decision;
    if (decision.action === 'suggestion') {
      const suggestion = pending?.provider === 'claude'
        ? pending.permissionSuggestions?.find(item => item.id === decision.suggestionId)
        : null;
      if (!suggestion?.entry) throw new Error('이 항상 허용 범위는 더 이상 유효하지 않습니다.');
      resolvedDecision = { action: 'allow', permissionSuggestionId: suggestion.id };
    }
    if (!attentionHookServer?.resolve(context.hookKey, resolvedDecision)) throw new Error('이 권한 또는 질문 요청은 이미 해결되었습니다.');
    return { ok: true };
  }
  if (context.kind === 'terminal') return respondToTerminalAttention(request, decision, callback);
  throw new Error('이 요청은 Whitebox 본 창에서 확인해야 합니다.');
}

function handleAttentionPopupDismiss(_request, meta = {}, callback = {}) {
  const context = callback.context || {};
  if (context.kind === 'hook' && meta.reason !== 'disabled') attentionHookServer?.resolve(context.hookKey, { action: 'none' });
  return { ok: true };
}

function handleAttentionPopupOpenMain(_request, callback = {}) {
  const context = callback.context || {};
  if (context.kind === 'hook') attentionHookServer?.resolve(context.hookKey, { action: 'none' });
  const session = sessionForAttention(
    context.rawSessionId || context.sessionId,
    context.provider,
    context.agentId,
  );
  if (context.workspaceTerminal === true && context.terminalId) {
    openAttentionSession({ id: context.sessionId }, 'terminal', { terminalId: context.terminalId, targetId: context.terminalId });
  }
  else if (session) {
    const terminalId = context.terminalId || popupTerminalSession(session)?.id || '';
    openAttentionSession(session, 'terminal', { terminalId, targetId: context.targetId || terminalId });
  }
  else showMainWindow();
  return { ok: true };
}

async function syncAttentionHookInstallation(enabled) {
  if (!attentionHookInstaller || !attentionHookServer) return;
  if (!SHARED_STATE.installsCliHooks) {
    attentionHookStatus = { status: 'warning', detail: '개발 앱은 AI 설정에 알림 연결을 설치하지 않습니다. 본 앱의 연결은 그대로 둡니다.' };
    return;
  }
  try {
    const result = enabled
      ? attentionHookInstaller.sync(true, attentionHookIdentity || await attentionHookServer.start())
      : attentionHookInstaller.sync(false);
    const reviewRequired = result.review?.required === true || result.review?.state === 'review-required';
    attentionHookStatus = {
      status: reviewRequired ? 'review-required' : result.warnings?.length ? 'warning' : (enabled ? 'installed' : 'disabled'),
      detail: (result.warnings || []).join(' '),
    };
  } catch (error) {
    attentionHookStatus = { status: 'error', detail: popupText(error?.message || error, 1_000) };
    reportRecoverableError('attention-hook-installation', error);
  }
}

async function saveAttentionPopupPreference(value = {}) {
  if (!attentionPopupPreferenceStore) loadAttentionPopupPreference();
  const saved = attentionPopupPreferenceStore.save(value);
  attentionPopupManager?.setEnabled(saved.enabled);
  if (attentionHookServer) attentionHookServer.requestTimeoutMs = saved.enabled ? 9 * 60 * 1000 : ATTENTION_PTY_OPEN_TIMEOUT_MS;
  if (!saved.enabled) {
    for (const request of [...hookAttentionRequests.values()]) attentionHookServer?.resolve(request.key, { action: 'none' });
  }
  reconcileAttentionActivations();
  return attentionPopupPreferenceSnapshot();
}

function syncSourcePluginMonitorState() {
  if (!sourcePluginControlHost) return;
  const state = sourcePluginControlHost.monitorState();
  if (monitorWorker) monitorWorker.postMessage({ type: 'source-plugin-state', ...state });
}

async function restartMonitorWorkerForSourceSettings() {
  if (!monitorWorkerConfig || demoCapture || isQuitting) return;
  monitorWorkerConfig.sourcePluginSettings = sourcePluginSettingsStore ? sourcePluginSettingsStore.snapshot() : {};
  monitorWorkerConfig.sourcePluginStatuses = sourcePluginControlHost ? sourcePluginControlHost.listSources() : [];
  monitorWorkerConfig.sourcePluginSnapshots = sourcePluginControlHost ? sourcePluginControlHost.monitorState().snapshots : {};
  const worker = monitorWorker;
  if (worker) {
    worker.__whiteboxIntentionalRestart = true;
    if (monitorWorker === worker) monitorWorker = null;
    rejectPendingDetails();
    try { worker.postMessage({ type: 'stop' }); } catch {}
    await worker.terminate().catch(error => reportRecoverableError('source-plugin-worker-restart', error));
  }
  startMonitorWorker();
}

function stopMonitorWorkerGracefully(worker, timeoutMs = 1_500) {
  if (!worker) return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.off('message', onMessage);
      Promise.resolve(worker.terminate()).catch(error => reportRecoverableError('monitor-worker-terminate', error)).finally(resolve);
    };
    const onMessage = message => {
      if (message && message.type === 'stopped') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    worker.on('message', onMessage);
    try { worker.postMessage({ type: 'stop' }); } catch { finish(); }
  });
}

function openAttentionSession(session, event = 'attention', target = {}) {
  if (!isProviderVisible(session && session.provider)) return;
  pendingAttentionSessionId = String(session && session.id || '');
  pendingAttentionEvent = event === 'completed' ? 'completed' : event === 'terminal' ? 'terminal' : 'attention';
  pendingAttentionTarget = {
    terminalId: popupText(target.terminalId, 512),
    targetId: popupText(target.targetId || target.terminalId, 512),
  };
  showMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.flashFrame(false);
  if (!rendererBootstrapped || mainWindow.webContents.isLoadingMainFrame()) return;
  try {
    mainWindow.webContents.send('agents:attention-requested', {
      sessionId: pendingAttentionSessionId,
      event: pendingAttentionEvent,
      ...pendingAttentionTarget,
    });
    pendingAttentionSessionId = '';
    pendingAttentionEvent = 'attention';
    pendingAttentionTarget = {};
  } catch (error) {
    reportRecoverableError('ipc-send:agents:attention-requested', error);
  }
}

function sendAttentionActivation(payload) {
  if (!mainWindow || mainWindow.isDestroyed() || !rendererBootstrapped) return false;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return false;
  try {
    contents.send('agents:attention-requested', payload);
    return true;
  } catch (error) {
    reportRecoverableError('ipc-send:agents:attention-requested', error);
    return false;
  }
}

function acknowledgeAttentionActivation(value = {}) {
  const result = attentionActivationCoordinator?.acknowledge(value)
    || { ok: false, acknowledged: false };
  if (result.acknowledged === true && ['opened-pty', 'opened-session', 'user-navigated', 'notified'].includes(result.status)) {
    const releasedActivationIds = new Set([
      result.activationId,
      ...(Array.isArray(result.suppressedActivationIds) ? result.suppressedActivationIds : []),
    ]);
    for (const request of hookAttentionRequests.values()) {
      const activation = attentionActivationRecord('hook', hookPopupRequest(request), request);
      if (!releasedActivationIds.has(activation?.activationId)) continue;
      attentionHookServer?.resolve(request.key, { action: 'none' });
    }
  }
  return result;
}

async function markRendererReady() {
  rendererBootstrapped = true;
  if (updateManager) sendUpdateState(updateManager.getState());
  try {
    if (!brandRendererStateRecovered) throw new Error('Renderer profile recovery did not complete');
    markProfileActive({
      currentPath: brandUserData.currentPath,
      selectedPath: rendererSessionDataPath,
    });
  } catch (error) {
    reportRecoverableError('brand-profile-active', error);
  }
  reconcileAttentionActivations();
  attentionActivationCoordinator?.rendererReady();
  flushTerminalPromptResolutions();
  if (pendingAttentionSessionId && mainWindow && !mainWindow.isDestroyed()) {
    const sessionId = pendingAttentionSessionId;
    const event = pendingAttentionEvent;
    try {
      mainWindow.webContents.send('agents:attention-requested', { sessionId, event, ...pendingAttentionTarget });
      pendingAttentionSessionId = '';
      pendingAttentionEvent = 'attention';
      pendingAttentionTarget = {};
    } catch (error) {
      reportRecoverableError('ipc-send:agents:attention-requested', error);
    }
  }
  const readiness = await signalRendererReady({
    request: pendingUpdateRelaunch,
    pid: process.pid,
    version: app.getVersion(),
  });
  return { ok: true, updateRelaunchReady: readiness.signaled };
}

function createAttentionNotifier() {
  return new AttentionNotifier({
    enabled: DESKTOP_NOTIFICATIONS_ENABLED,
    completionOnly: true,
    Notification,
    isSupported: () => Notification.isSupported(),
    copy: (session, event, detail) => {
      const provider = providerList().find(item => item.id === session.provider);
      const notificationDetail = [...String(detail || '').replace(/\s+/g, ' ').trim()].slice(0, 240).join('');
      const notificationCopy = event === 'completed'
        ? (notificationDetail || mainText('completionFallback'))
        : (notificationDetail || session.title || '이름 없는 작업');
      return {
        title: mainText(event === 'completed' ? 'completionTitle' : 'attentionTitle'),
        body: mainText('attentionBody', {
          provider: provider && provider.label || session.provider || 'AI',
          title: notificationCopy,
        }),
      };
    },
    onOpen: openAttentionSession,
    // OS notification failure must never foreground or navigate the app.
    onFallback: () => {},
  });
}

function notifyTerminalPrompt(payload = {}) {
  const sessionId = String(payload.sessionId || '').slice(0, 500);
  const fingerprint = String(payload.fingerprint || '').slice(0, 1_000);
  const kind = String(payload.kind || '').slice(0, 120);
  if (!attentionNotifier || !sessionId || !fingerprint) return { ok: false, notified: false };
  const session = (lastSnapshot.sessions || []).find(item => String(item.id || '') === sessionId);
  if (!session || !isProviderVisible(session.provider)) return { ok: false, notified: false };
  const notification = attentionNotifier.notifyExplicitPrompt(session, {
    fingerprint,
    kind,
    title: String(payload.title || '').slice(0, 240),
  });
  return { ok: true, notified: Boolean(notification) };
}

function sendUpdateState(update) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.webContents.send('app:update-state', update); } catch (error) { reportRecoverableError('ipc-send:app:update-state', error); }
}

function installationType() {
  if (app.isPackaged) return 'desktop';
  return fs.existsSync(path.join(__dirname, '.git')) ? 'source' : 'npm';
}

function currentInstallType() {
  return process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : installationType();
}

async function updateInstallPlan() {
  const sourceInstallType = currentInstallType();
  // The dev app must never replace the installed app with an update.
  const desktopAppPath = APP_IDENTITY.isDev ? '' : await findInstalledDesktopApp({
    platform: process.platform,
    installType: sourceInstallType,
    appPath: process.execPath,
  });
  const macBundle = process.platform === 'darwin' ? macAppBundlePath(desktopAppPath) : '';
  const automatic = Boolean(desktopAppPath) && (process.platform === 'win32'
    || (Boolean(macBundle) && !macBundle.startsWith('/Volumes/')));
  return {
    sourceInstallType,
    installType: automatic ? 'desktop' : sourceInstallType,
    installMode: automatic ? 'automatic' : 'manual',
    appPath: automatic ? desktopAppPath : process.execPath,
  };
}

async function updateWorkloadImpact(appPath = process.execPath) {
  let sessions = [];
  if (terminalManager instanceof TerminalHostClient) sessions = await terminalManager.listFresh();
  else if (terminalManager && typeof terminalManager.list === 'function') sessions = terminalManager.list();
  const externalHost = terminalManager instanceof TerminalHostClient
    && await externalTerminalHost(terminalManager, appPath);
  return {
    externalHost,
    terminalSessions: externalHost ? [] : sessions.filter(requiresUpdateShutdown),
    // Summary analyses are Whitebox's own disposable calls: they are requeued
    // and re-run after the restart, so they never hold an update back.
    agentRuns: backgroundAgentRuns().filter(run => run.kind !== 'terminal-review'),
  };
}

async function confirmActiveTerminalUpdate(impact) {
  const terminalCount = impact.terminalSessions.length;
  const runCount = impact.agentRuns.length;
  if (!terminalCount && !runCount) return true;
  const options = {
    type: 'warning',
    title: mainText('updateActiveTitle'),
    message: mainText('updateActiveMessage', { terminalCount, runCount }),
    detail: mainText('updateActiveDetail'),
    buttons: [mainText('updateLater'), mainText('updateNow')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const result = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  return result.response === 1;
}

async function confirmForceTerminalUpdate(error) {
  const options = {
    type: 'warning',
    title: mainText('updateForceTitle'),
    message: mainText('updateForceMessage'),
    detail: mainText('updateForceDetail', { reason: String(error?.message || '') }),
    buttons: [mainText('updateLater'), mainText('updateForceNow')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const result = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  return result.response === 1;
}

async function connectTerminalForStartup(timeoutMs = 4_000) {
  const connection = terminalManager.connect();
  let timedOut = false;
  let timer = null;
  connection.then(() => {
    const sessions = visibleTerminalSessions(terminalManager.list());
    sendTerminal('terminals:state', { change: timedOut ? 'reconnected' : 'connected', session: null, sessions });
    sendTerminal('terminals:connection', { state: 'connected', message: mainText('terminalHostReconnected') });
    updateBackgroundTrayMenu();
  }).catch(error => {
    if (timedOut) reportRecoverableError('terminal-host-late-connect', error);
  });
  try {
    await Promise.race([
      connection,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error('명령창 연결을 뒤에서 계속합니다.'));
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    reportRecoverableError('terminal-host-startup-connect', error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function recordUpdateInstallEvent(attemptId, stage, detail = {}) {
  try {
    fs.mkdirSync(userFile('updates'), { recursive: true });
    fs.appendFileSync(userFile('updates/install-attempts.jsonl'), JSON.stringify({
      at: new Date().toISOString(), attemptId, stage, pid: process.pid, ...detail,
    }) + '\n', 'utf8');
  } catch (error) { reportRecoverableError('update-install-log', error); }
}

function updateBlockedByRunsMessage(runs) {
  const questionnaires = runs.filter(run => run.kind === 'questionnaire').length;
  const direct = runs.length - questionnaires;
  const parts = [questionnaires ? `질문지 생성 ${questionnaires}개` : '', direct ? `앱에서 직접 실행한 AI 작업 ${direct}개` : ''].filter(Boolean).join('와 ');
  return `${parts}가 진행 중이라 설치를 보류했습니다. 앱을 재시작하면 이 작업이 끊기므로 강제 종료하지 않았습니다. 끝난 뒤 다시 업데이트해 주세요. 터미널 작업과 요약 분석은 업데이트를 막지 않습니다.`;
}

async function performDownloadedUpdateInstall(attemptId) {
  if (!updateManager) throw new Error('업데이트 기능이 아직 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.');
  recordUpdateInstallEvent(attemptId, 'download');
  const downloaded = await updateManager.download();
  recordUpdateInstallEvent(attemptId, 'downloaded', { downloadedPath: downloaded.downloadedPath, version: downloaded.latestVersion });
  const installPlan = await updateInstallPlan();
  const launchOptions = {
    platform: process.platform,
    installType: installPlan.installType,
    installerPath: downloaded.downloadedPath,
    downloadsDir: userFile('updates'),
    appPath: installPlan.appPath,
    expectedVersion: downloaded.latestVersion,
    parentPid: process.pid,
    environment: { WHITEBOX_UPDATE_PROFILE_PATH: userFile('') },
    shell,
    allowUnsignedWindowsUpdates: ALLOW_UNSIGNED_WINDOWS_UPDATES,
    allowUnsignedMacUpdates: ALLOW_UNSIGNED_MAC_UPDATES,
  };
  let terminalShutdownAttempted = false;
  let agentRunnerPrepared = false;
  let reviewStoppedForUpdate = false;
  let prepareWorkload = null;
  if (canInstallSilently(launchOptions)) {
    const impact = await updateWorkloadImpact(installPlan.appPath);
    if (impact.agentRuns.length) {
      throw new Error(updateBlockedByRunsMessage(impact.agentRuns));
    }
    if (!impact.externalHost && impact.terminalSessions.length) {
      throw new Error('현재 명령창은 구버전 앱의 설치 폴더에서 실행 중입니다. 작업을 유지하기 위해 설치를 보류했습니다. 작업을 마친 뒤 업데이트하면 이후 명령창은 앱 재시작 중에도 계속 실행됩니다.');
    }
    if (!await confirmActiveTerminalUpdate(impact)) {
      return { ...updateManager.getState(), installMode: 'automatic', installCanceled: true };
    }
    prepareWorkload = async () => {
      recordUpdateInstallEvent(attemptId, 'workload-shutdown');
      if (terminalReview) {
        reviewStoppedForUpdate = true;
        recordUpdateInstallEvent(attemptId, 'review-requeued', terminalReview.stopForUpdate());
      }
      if (runner) {
        runner.prepareForUpdate(impact.agentRuns);
        agentRunnerPrepared = true;
        requireAgentRunnerUpdateShutdown(await runner.dispose());
      }
      terminalShutdownAttempted = true;
      if (terminalManager instanceof TerminalHostClient) {
        if (impact.externalHost) {
          if (!await externalTerminalHost(terminalManager, installPlan.appPath)) {
            throw new Error('업데이트 준비 중 명령창 연결 프로그램의 소유자가 바뀌었습니다. 다시 시도해 주세요.');
          }
          // An external/development host and its work keep running. Disconnect
          // this app only; never send shutdown-if-idle to that host.
          terminalManager.updateShutdown = true;
          terminalManager.dispose({ preserveHost: true });
          recordUpdateInstallEvent(attemptId, 'external-terminal-host-preserved');
        } else {
          await terminalManager.shutdownForUpdate(impact.terminalSessions);
        }
      } else if (terminalManager) {
        await terminalManager.dispose({ preserveSessions: true });
      }
      recordUpdateInstallEvent(attemptId, 'workload-stopped');
    };
  }
  let outcome;
  try {
    updateManager.setState({ status: 'installing', error: '' });
    // Start the helper's parent-exit timer only after workload shutdown.
    await verifyDownloadedInstaller(launchOptions);
    await preflightAutomaticUpdate(launchOptions);
    if (prepareWorkload) await prepareWorkload();
    outcome = await launchDownloadedUpdate(launchOptions);
    recordUpdateInstallEvent(attemptId, 'helper-ready', outcome);
  } catch (error) {
    let failure = error;
    const cancellationUnconfirmed = error?.code === 'UPDATE_HELPER_CANCELLATION_UNCONFIRMED';
    if (cancellationUnconfirmed) {
      activateUpdateHelperCancellationGuard();
      const guardedError = new Error(`${error.message} 앱을 종료하지 않은 채 최소 60초 기다린 뒤 업데이트를 다시 시도해 주세요.`);
      guardedError.code = error.code;
      guardedError.cause = error;
      failure = guardedError;
    }
    if (reviewStoppedForUpdate) terminalReview?.resumeAfterUpdate();
    if (agentRunnerPrepared && runner && !runner.resumeAfterUpdateFailure()) {
      if (!cancellationUnconfirmed) {
        const stoppedError = new Error(`${error.message} 직접 실행 작업 기능은 안전을 위해 중지된 상태입니다. Whitebox를 다시 시작해 주세요.`);
        stoppedError.code = error.code || 'UPDATE_AGENT_RUNNER_RESTART_REQUIRED';
        stoppedError.cause = error;
        failure = stoppedError;
      }
      reportRecoverableError('update-agent-runner-remains-stopped', failure);
    }
    if (terminalShutdownAttempted && terminalManager instanceof TerminalHostClient) {
      terminalManager.recoverAfterUpdateFailure()
        .catch(reconnectError => reportRecoverableError('update-terminal-host-recover', reconnectError));
    }
    throw failure;
  }
  if (outcome.mode === 'automatic') {
    recordUpdateInstallEvent(attemptId, 'quit-requested');
    isQuitting = true;
    setImmediate(() => app.quit());
  } else if (terminalShutdownAttempted && terminalManager instanceof TerminalHostClient) {
    terminalManager.recoverAfterUpdateFailure()
      .catch(error => reportRecoverableError('update-terminal-host-recover', error));
  }
  if (outcome.mode !== 'automatic') updateManager.setState({ status: 'downloaded', error: '' });
  return { ...updateManager.getState(), installMode: outcome.mode };
}

function installDownloadedUpdate() {
  if (updateInstallPromise) return updateInstallPromise;
  const attemptId = crypto.randomUUID();
  updateInstallPromise = performDownloadedUpdateInstall(attemptId).then(result => {
    if (result.installMode !== 'automatic' || result.installCanceled) updateInstallPromise = null;
    return result;
  }, error => {
    recordUpdateInstallEvent(attemptId, 'failed', { error: error.message, code: error.code || '' });
    if (updateManager) {
      const current = updateManager.getState();
      updateManager.setState({ status: current.downloadedPath ? 'downloaded' : current.asset ? 'available' : 'error', error: error.message });
    }
    updateInstallPromise = null;
    throw error;
  });
  return updateInstallPromise;
}

async function setupAttentionRuntime() {
  const preference = loadAttentionPopupPreference();
  attentionActivationCoordinator = new AttentionActivationCoordinator({
    enabled: false,
    // Incoming permission requests update status without stealing window focus.
    onShow: () => {},
    onDeliver: sendAttentionActivation,
    onCancel: sendAttentionActivation,
    onError: (error, detail) => reportRecoverableError(
      `attention-activation:${detail?.phase || 'runtime'}`,
      error,
    ),
  });
  if (rendererBootstrapped) attentionActivationCoordinator.rendererReady();
  attentionPopupManager = new AttentionPopupManager({
    BrowserWindow,
    screen,
    preloadPath: path.join(__dirname, 'attention-popup-preload.js'),
    htmlPath: path.join(__dirname, 'renderer', 'attention-popup.html'),
    enabled: preference.enabled,
    onDecide: handleAttentionPopupDecision,
    onDismiss: handleAttentionPopupDismiss,
    onOpenMain: handleAttentionPopupOpenMain,
    onError: (error, detail) => reportRecoverableError(`attention-popup:${detail?.phase || 'runtime'}`, error),
  });
  attentionHookServer = new AttentionHookServer({
    enabled: true,
    // Keep interactive requests pending for a human; PTY-only mode retains its bounded handoff.
    requestTimeoutMs: preference.enabled ? 9 * 60 * 1000 : ATTENTION_PTY_OPEN_TIMEOUT_MS,
    runtimeFile: userFile('attention-hook-runtime.json'),
    onRequest: request => {
      if (!isProviderVisible(request.provider)) return { action: 'none' };
      hookAttentionRequests.set(request.key, request);
      reconcileAttentionActivations();
      return undefined;
    },
    onResolved: ({ request }) => {
      const mapped = hookPopupRequest(request);
      const activation = attentionActivationRecord('hook', mapped, request);
      const semanticKind = request.kind === 'question' ? 'input' : 'approval';
      const handoffKey = attentionActivationHandoffKey({ ...activation, semanticKind });
      if (handoffKey) attentionActivationHandoffs.set(
        handoffKey,
        Date.now() + ATTENTION_ACTIVATION_HANDOFF_MS,
      );
      hookAttentionRequests.delete(request.key);
      reconcileAttentionActivations();
    },
    onError: (error, detail) => reportRecoverableError(`attention-hook:${detail?.phase || 'runtime'}`, error),
  });
  attentionHookInstaller = new AttentionHookInstaller();
  try {
    attentionHookIdentity = await attentionHookServer.start();
  } catch (error) {
    attentionHookStatus = { status: 'error', detail: popupText(error?.message || error, 1_000) };
    reportRecoverableError('attention-hook-start', error);
  }
  if (attentionHookIdentity) await syncAttentionHookInstallation(true);
  reconcileAttentionActivations();
}

function sameProfilePath(left, right) {
  const normalized = value => {
    const resolved = path.resolve(String(value || ''));
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalized(left) === normalized(right);
}

async function recoverBrandRendererState() {
  const alternatePath = sameProfilePath(rendererSessionDataPath, brandUserData.currentPath)
    ? brandUserData.legacyPath
    : brandUserData.currentPath;
  if (!alternatePath || sameProfilePath(alternatePath, rendererSessionDataPath)) {
    brandRendererStateRecovered = true;
    return;
  }
  let alternateState;
  try {
    alternateState = fs.lstatSync(alternatePath);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      brandRendererStateRecovered = true;
      return;
    }
    throw error;
  }
  if (alternateState.isSymbolicLink() || !alternateState.isDirectory()) {
    throw new Error(`Alternate renderer profile is unsafe: ${alternatePath}`);
  }
  const result = await recoverRendererStateFromAlternateProfile({
    BrowserWindow,
    ipcMain,
    sourceSession: session.fromPath(path.resolve(alternatePath)),
    destinationSession: session.defaultSession,
    htmlPath: path.join(__dirname, 'renderer', 'brand-profile-recovery.html'),
    preloadPath: path.join(__dirname, 'brand-profile-recovery-preload.js'),
  });
  for (const warning of result.warnings || []) {
    reportRecoverableError(`brand-renderer-state:${warning}`, new Error(warning));
  }
  brandRendererStateRecovered = result.ok === true;
}

async function setupRuntime() {
  loadProviderVisibility();
  if (!demoCapture) await setupAttentionRuntime();
  const runsDir = userFile('agent-runs');
  runner = new AgentRunner({ runsDir });
  if (!demoCapture) {
    backgroundQuestionnaire = new BackgroundQuestionnaire({
      file: userFile('questionnaires.json'), runner, requestDetail: requestAgentDetail,
      enabled: false,
    });
    backgroundQuestionnaire.on('changed', () => sendSnapshot(visibleSnapshotSessions(lastSnapshot)));
  }
  const terminalStoreFile = userFile('terminal-sessions.json');
  const jevAnalysis = new (require('./src/jevAnalysis').JevAnalysis)({ file: userFile('jev-analysis-key.json'), secure: safeStorage });
  terminalReview = new TerminalReview({ jev: jevAnalysis, manager: () => terminalManager, runner, file: userFile('terminal-reviews.json'), records: () => [...(terminalCollaboration?.jobs?.values() || [])] });
  terminalReview.on('changed', payload => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('terminals:review-state', payload);
  });
  const terminalHostFile = userFile('terminal-host.json');
  terminalManager = demoCapture
    ? new TerminalManager({
      ...SHARED_STATE.terminalHost,
      storeFile: terminalStoreFile,
      onPersistenceError: (operation, error) => reportRecoverableError(`terminal-sessions:${operation}`, error),
    })
    : new TerminalHostClient({
      discoveryFile: terminalHostFile,
      spawnHost: async () => launchTerminalHost({
        ...await prepareTerminalHostRuntime({
          isPackaged: app.isPackaged,
          executable: resolveTerminalHostExecutable({ isPackaged: app.isPackaged }),
          script: path.join(__dirname, 'src', 'terminalHostDaemon.js'),
          runtimeRoot: userFile('terminal-runtimes'),
        }),
        storeFile: terminalStoreFile,
        discoveryFile: terminalHostFile,
        bridgeHome,
        ...SHARED_STATE.terminalHost,
      }),
    });
  if (!demoCapture) {
    terminalViewers = new (require('./src/terminalViewers').TerminalViewers)({ manager: () => terminalManager });
    startPhoneWeb();
    terminalViewers.on('change', payload => sendTerminal('terminals:viewers', payload));
    terminalManager.on('data', payload => terminalViewers.data(payload));
    terminalManager.on('state', payload => terminalViewers.state(payload));
    terminalManager.on('data', payload => sendTerminal('terminals:data', payload));
    terminalManager.on('state', payload => {
      if (payload.change === 'removed') terminalReview?.forget(payload.session?.id);
      if (!payload.session || (!payload.session.transient && (payload.session.type !== 'agent' || isProviderVisible(payload.session.provider)))) {
        sendTerminal('terminals:state', { ...payload, sessions: visibleTerminalSessions(payload.sessions) });
      }
      updateBackgroundTrayMenu();
      if (monitorWorker) monitorWorker.postMessage({ type: 'bridge-presence', bridges: bridgePresence() });
    });
    terminalManager.on('disconnect', () => {
      sendTerminal('terminals:connection', { state: 'reconnecting', message: mainText('terminalHostReconnecting') });
    });
    terminalManager.on('reconnect', payload => {
      const sessions = visibleTerminalSessions(payload?.sessions || terminalManager.list());
      sendTerminal('terminals:state', { change: 'reconnected', session: null, sessions });
      sendTerminal('terminals:connection', { state: 'connected', message: mainText('terminalHostReconnected') });
      updateBackgroundTrayMenu();
      if (monitorWorker) monitorWorker.postMessage({ type: 'bridge-presence', bridges: bridgePresence() });
    });
    terminalManager.on('reconnect-error', error => {
      sendTerminal('terminals:connection', {
        state: 'failed',
        message: mainText('terminalHostReconnectFailed', { reason: error?.message || String(error) }),
      });
    });
    // Start the host before update discovery and provider probing. Terminal IPC
    // can reuse this same in-flight connection without delaying the first window.
    connectTerminalForStartup();
  }
  const installPlan = await updateInstallPlan();
  let updateCurrentVersion = app.getVersion();
  let updateCurrentVersionKnown = true;
  let updateBlockedReason = APP_IDENTITY.isDev ? '개발 앱은 업데이트하지 않습니다. 소스 코드를 직접 갱신하세요.' : '';
  if (installPlan.installMode === 'automatic' && ['source', 'npm'].includes(installPlan.sourceInstallType)) {
    try {
      const installedVersion = await readDesktopAppVersion({
        platform: process.platform,
        appPath: installPlan.appPath,
      });
      if (installedVersion) updateCurrentVersion = installedVersion;
      else throw new Error('설치된 데스크톱 앱의 버전을 확인하지 못했습니다.');
    } catch (error) {
      updateCurrentVersionKnown = false;
      updateBlockedReason = '설치된 데스크톱 앱의 버전을 확인할 수 없어 안전하게 업데이트할 수 없습니다.';
      reportRecoverableError('installed-app-version', error);
    }
  }
  updateManager = new UpdateManager({
    currentVersion: updateCurrentVersion,
    platform: process.platform,
    arch: process.arch,
    installType: installPlan.sourceInstallType,
    targetInstallType: installPlan.installType,
    installMode: installPlan.installMode,
    currentVersionKnown: updateCurrentVersionKnown,
    blockedReason: updateBlockedReason,
    isInstallBusy: () => Boolean(updateInstallPromise) || isQuitting,
    fetch: (...args) => net.fetch(...args),
    shell,
    downloadsDir: userFile('updates'),
    verifyInstaller: installerPath => verifyDownloadedInstaller({
      installerPath,
      platform: process.platform,
      allowUnsignedWindowsUpdates: ALLOW_UNSIGNED_WINDOWS_UPDATES,
      allowUnsignedMacUpdates: ALLOW_UNSIGNED_MAC_UPDATES,
    }),
  });
  updateManager.on('state', sendUpdateState);
  attentionNotifier = createAttentionNotifier();
  sourcePluginSettingsStore = new SourcePluginSettingsStore(userFile('source-plugins.json'));
  cmuxMembership = new CmuxMembership(userFile('cmux-membership.json'));
  if (isSourcePluginEnabled(sourcePluginSettingsStore.snapshot(), 'builtin.cmux')) {
    const inventory = await cmuxClient.list();
    cmuxMembership.update(inventory.groups || [], lastSnapshot.sessions || []);
  }
  sourcePluginControlHost = new SourcePluginControlHost({
    platform: process.platform,
    home: os.homedir(),
    settingsStore: sourcePluginSettingsStore,
  });
  sourcePluginControlHost.on('changed', () => {
    syncSourcePluginMonitorState();
    refreshMonitor();
  });
  sourcePluginControlHost.on('cleanup-error', error => {
    reportRecoverableError('source-plugin-cleanup', error);
  });
  await sourcePluginControlHost.initialize();
  if (process.platform === 'darwin') {
    sourcePluginRefreshTimer = setInterval(() => {
      sourcePluginControlHost?.refresh().catch(error => reportRecoverableError('source-plugin-refresh', error));
    }, 2_500);
    if (typeof sourcePluginRefreshTimer.unref === 'function') sourcePluginRefreshTimer.unref();
  }
  if (!demoCapture) {
    updateManager.startPeriodicChecks();
    updateManager.check({ surfaceError: false }).then(update => {
      if (update.status !== 'idle' || isQuitting) return;
      startupUpdateRetryTimer = setTimeout(() => {
        startupUpdateRetryTimer = null;
        updateManager?.check({ surfaceError: false })
          .catch(error => reportRecoverableError('startup-update-retry', error));
      }, 20_000);
      if (typeof startupUpdateRetryTimer.unref === 'function') startupUpdateRetryTimer.unref();
    }).catch(error => reportRecoverableError('startup-update-check', error));
  }
  if (demoCapture) {
    availability = Object.fromEntries(providerList().map(provider => [provider.id, true]));
    return;
  }
  try {
    bridgeLauncher = installBridgeLauncher(bridgeHome);
  } catch (error) {
    bridgeLauncher = null;
    reportRecoverableError('bridge-launcher-install', error);
  }
  availability = probeProviders();
  const sourcePluginState = sourcePluginControlHost.monitorState();
  monitorWorkerConfig = {
    runsDir,
    home: os.homedir(),
    intervalMs: MONITOR_INTERVAL_MS,
    availability,
    sourcePluginSettings: sourcePluginSettingsStore.snapshot(),
    sourcePluginStatuses: sourcePluginState.statuses,
    sourcePluginSnapshots: sourcePluginState.snapshots,
  };
  startMonitorWorker();
  runner.on('changed', event => {
    if (runner.questionnaireIds.has(event.runId)) return;
    if (monitorWorker) monitorWorker.postMessage({ type: 'scan' });
    updateBackgroundTrayMenu();
  });
}

function terminalComprehensionOwnershipVerified(session) {
  const linkedSessionId = String(session?.agentLinkedSessionId || '').trim();
  const initialPromptFingerprint = String(session?.initialPromptFingerprint || '').trim().toLowerCase();
  const bindingPromptFingerprint = String(session?.agentLinkedPromptFingerprint || '').trim().toLowerCase();
  return session?.comprehensionContractInjected === true
    && Boolean(linkedSessionId)
    && linkedSessionId === String(session?.bridgeId || '').trim()
    && /^[a-f0-9]{64}$/u.test(initialPromptFingerprint)
    && bindingPromptFingerprint === initialPromptFingerprint;
}

function bridgePresenceSessionEligible(session) {
  const live = session?.status === 'running' || session?.status === 'starting';
  const provisionalFork = Boolean(session?.agentForkSourceSessionId
    && session?.agentForkSourceSignature);
  // `stopping` is only an intent until the process tree exit is acknowledged.
  // Keep a provisional fork visible to the monitor during that interval and
  // for persisted orphan PIDs whose liveness is still alive/unknown. Otherwise
  // the child-card binding guard disappears early and can expose an unverified
  // fork child while the original fork process may still own the conversation.
  const forkExitUnconfirmed = provisionalFork && (session?.status === 'stopping'
    || session?.terminationPending === true
    || session?.terminationUncertain === true);
  // A completed app-owned task no longer has a live PTY to discover. Retain a
  // provenance-only projection only when TerminalManager restored the exact
  // fresh-launch contract and its persisted prompt-bound agentBinding.
  return live || forkExitUnconfirmed || terminalComprehensionOwnershipVerified(session);
}

function projectTerminalBridgePresence(sessions, platform = process.platform) {
  const localEnvironment = platform === 'win32' ? 'windows' : (platform === 'darwin' ? 'macos' : 'linux');
  return (Array.isArray(sessions) ? sessions : [])
    .filter(session => {
      const persistedProvenance = session?.comprehensionProvenanceOnly === true
        && session?.transient === true
        && session?.status === 'exited'
        && session?.pid == null
        && terminalComprehensionOwnershipVerified(session);
      return (!session?.transient || persistedProvenance)
      && session?.type === 'agent'
      && bridgePresenceSessionEligible(session)
      // A still-running v1.7.3 host may retain these records until its next
      // safe restart. Do not project the recursive chain into agent cards.
      && !isInternalTerminalProjectionSessionId(session.bridgeId);
    })
    .map(session => {
      const comprehensionOwnershipVerified = terminalComprehensionOwnershipVerified(session);
      const live = session.status === 'running' || session.status === 'starting';
      const forkExitUnconfirmed = Boolean(session.agentForkSourceSessionId
        && session.agentForkSourceSignature
        && (session.status === 'stopping'
          || session.terminationPending === true
          || session.terminationUncertain === true));
      return {
        id: session.bridgeId || session.id,
        bridgeId: session.bridgeId || '',
        linkedSessionId: session.bridgeId || '',
        terminalId: session.id,
        title: session.title || '',
        provider: session.provider,
        backend: session.backend || '',
        managedTmuxSession: session.managedTmuxSession || '',
        pid: session.pid,
        cwd: session.cwd,
        startedAt: session.createdAt,
        environment: session.distro && platform === 'win32' ? 'wsl' : localEnvironment,
        distro: session.distro || '',
        initialPromptFingerprint: session.initialPromptFingerprint || '',
        initialPromptFingerprintVersion: session.initialPromptFingerprintVersion || '',
        comprehensionContractInjected: session.comprehensionContractInjected === true,
        comprehensionOwnershipVerified,
        comprehensionBoundSessionId: comprehensionOwnershipVerified ? session.agentLinkedSessionId : '',
        comprehensionPromptFingerprint: comprehensionOwnershipVerified
          ? session.agentLinkedPromptFingerprint
          : '',
        comprehensionProvenanceOnly: session.comprehensionProvenanceOnly === true
          || (comprehensionOwnershipVerified && !live && !forkExitUnconfirmed),
        agentForkSourceSessionId: session.agentForkSourceSessionId || '',
        agentForkSourceSignature: session.agentForkSourceSignature || '',
        creationId: session.creationId || '',
        forkProofAuthority: session.agentForkSourceSessionId ? 'codex-fork-lineage-v1' : '',
        kind: 'bridge',
        label: 'Whitebox 외부 명령창 연결',
      };
    });
}

function bridgePresence() {
  return terminalManager ? projectTerminalBridgePresence(terminalManager.list()) : [];
}

/** @returns {import('./src/contracts').BootstrapPayload} */
function bootstrapState() {
  return {
    providers: providerList(),
    availability,
    workspaces: listWorkspaces(),
    snapshot: visibleSnapshotSessions(lastSnapshot),
    activeRuns: runner ? runner.listVisibleActive() : [],
    versions: { app: app.getVersion(), electron: process.versions.electron, node: process.versions.node },
    terminalWorkspace: { defaultCwd: require('./src/terminalDefaultCwd').defaultTerminalCwd(), homeCwd: os.homedir() },
    platform: {
      id: process.platform,
      label: process.platform === 'darwin' ? 'macOS' : (process.platform === 'win32' ? 'Windows' : 'Linux'),
      computerName: os.hostname(),
      localShell: process.platform === 'win32' ? 'powershell' : 'shell',
      localShellLabel: process.platform === 'darwin' ? 'macOS 명령창' : (process.platform === 'win32' ? 'Windows 명령창' : 'Linux 명령창'),
      nativeTmux: process.platform !== 'win32',
    },
    bridgeCli: bridgeLauncher,
    update: updateManager ? updateManager.getState() : null,
    providerVisibility: providerVisibilityStore ? providerVisibilityStore.snapshot() : { hidden: [] },
    attentionPopups: attentionPopupPreferenceSnapshot(),
    questionnaire: questionnairePreferences().snapshot(),
    sourcePlugins: sourcePluginControlHost ? sourcePluginControlHost.listSources() : [],
    sourcePluginSettings: sourcePluginSettingsStore
      ? sourcePluginSettingsStore.snapshot()
      : {
        version: SOURCE_PLUGIN_SETTINGS_VERSION,
        enabledPluginIds: [...DESKTOP_SOURCE_PLUGIN_IDS],
        asideHistoryFolders: [],
      },
  };
}

async function requestAgentDetail(sessionId) {
  const requestedSessionId = String(sessionId || '');
  const sourceCard = (lastSnapshot.sessions || []).find(session => session.id === requestedSessionId);
  const canonicalSourceMatch = /^(builtin\.(?:opencode|aside)):/.exec(requestedSessionId);
  const requestedSourcePluginId = sourceCard?.sourcePluginId || canonicalSourceMatch?.[1] || '';
  if (requestedSourcePluginId && !isSourcePluginEnabled(sourcePluginSettingsStore?.snapshot(), requestedSourcePluginId)) {
    return null;
  }
  if (sourceCard?.sourcePluginId === ASIDE_MANIFEST.id && sourcePluginControlHost) {
    try {
      const detail = await sourcePluginControlHost.detail(sourceCard);
      if (detail) return { ...sourceCard, ...normalizeSourceSession({ ...sourceCard, ...detail }, ASIDE_MANIFEST, { platform: process.platform }) };
    } catch (error) {
      reportRecoverableError('aside-session-detail', error);
    }
  }
  return new Promise(resolve => {
    if (!monitorWorker || requestedSessionId.length > 500) return resolve(null);
    const card = (lastSnapshot.sessions || []).find(session => session.id === requestedSessionId);
    if (card && !card.sourcePluginId && !isProviderVisible(card.provider)) return resolve(null);
    const desktopPluginId = card && !card.sourcePluginId ? desktopSourcePluginId(card.clientKind) : '';
    if (desktopPluginId && sourcePluginSettingsStore
      && !isSourcePluginEnabled(sourcePluginSettingsStore.snapshot(), desktopPluginId)) return resolve(null);
    const requestId = ++detailRequestId;
    const timer = setTimeout(() => {
      if (!pendingDetails.has(requestId)) return;
      pendingDetails.delete(requestId);
      resolve(null);
    }, 15000);
    pendingDetails.set(requestId, {
      resolve: value => {
        clearTimeout(timer);
        resolve(value);
      },
    });
    monitorWorker.postMessage({ type: 'detail', requestId, sessionId: requestedSessionId });
  });
}

function registerIpcHandlers() {
  registerAppIpc({
    handleTrusted,
    bootstrap: bootstrapState,
    rendererReady: markRendererReady,
    backgroundState: () => ({
      visible: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
      backgroundSessions: backgroundWorkloadCount(),
      backgroundTerminals: backgroundTerminalSessions().length,
      backgroundRuns: backgroundAgentRuns().length,
      trayReady: Boolean(backgroundTray),
    }),
    show: () => { showMainWindow(); return { ok: true }; },
    setLocale: locale => {
      appLocale = ['ko', 'en', 'zh-CN'].includes(locale) ? locale : DEFAULT_LOCALE;
      updateBackgroundTrayMenu();
      installApplicationMenu();
      reconcileAttentionActivations();
      return { locale: appLocale };
    },
    setThemeAppearance: setAppearanceTheme,
    setLookAppearance: setAppearanceLook,
    setProviderVisibility: saveProviderVisibility,
    setAttentionPopups: saveAttentionPopupPreference,
    setQuestionnairePreference: saveQuestionnairePreference,
    ackAttentionActivation: acknowledgeAttentionActivation,
    syncAttentionPrompts: syncTerminalAttentionPrompts,
    notifyAttentionPrompt: notifyTerminalPrompt,
    updateManager: () => updateManager,
    installUpdate: installDownloadedUpdate,
  });
  registerAgentIpc({
    handleTrusted,
    snapshot: () => { refreshMonitor(); return visibleSnapshotSessions(lastSnapshot); },
    requestDetail: async id => {
      const detail = await requestAgentDetail(id);
      if (runner?.isQuestionnaireSession(detail)) return null;
      return detail && backgroundQuestionnaire ? backgroundQuestionnaire.project(detail) : detail;
    },
    retryQuestionnaire: id => backgroundQuestionnaire?.retry(id) || { ok: false },
    runner: () => runner,
    isProviderVisible,
    probeProviders: () => {
      availability = probeProviders();
      if (monitorWorker) monitorWorker.postMessage({ type: 'availability', availability });
      refreshMonitor();
      return availability;
    },
  });
  registerSourcePluginIpc({
    handleTrusted,
    host: () => sourcePluginControlHost,
    resolveSession: sessionId => {
      if (!sessionId || sessionId.length > 500) throw new Error('source session ID가 올바르지 않습니다.');
      const session = (lastSnapshot.sessions || []).find(item => item.id === sessionId && item.sourcePluginId);
      if (!session) throw new Error('source session을 찾을 수 없습니다.');
      if (!isSourcePluginEnabled(sourcePluginSettingsStore?.snapshot(), session.sourcePluginId)) {
        throw new Error('설정에서 비활성화된 source plugin의 작업은 조작할 수 없습니다.');
      }
      return session;
    },
    setSourcePluginEnabled: (pluginId, enabled) => {
      if (pluginId === 'builtin.cmux' || DESKTOP_SOURCE_PLUGIN_IDS.includes(String(pluginId || ''))) {
        // Desktop toggles have no monitor plugin behind them — they only gate
        // core sessions in the snapshot, so a settings save plus a re-filtered
        // snapshot push is the complete state change.
        const update = sourcePluginSettingsUpdateQueue.catch(() => {}).then(() => {
          const settings = sourcePluginSettingsStore.setPluginEnabled(pluginId, enabled === true);
          if (pluginId === 'builtin.cmux' && !enabled) {
            cmuxMembership?.update([], []);
            cmuxClient.entries = [];
            monitorWorker?.postMessage({ type: 'cmux-sessions', sessions: [] });
            backgroundQuestionnaire?.observe(visibleSnapshotSessions(lastSnapshot).sessions);
          }
          sendSnapshot(visibleSnapshotSessions(lastSnapshot));
          return {
            ok: true,
            settings,
            sources: sourcePluginControlHost ? sourcePluginControlHost.listSources() : [],
            warning: '',
          };
        });
        sourcePluginSettingsUpdateQueue = update.catch(() => {});
        return update;
      }
      const update = sourcePluginSettingsUpdateQueue.catch(() => {}).then(() => applySourcePluginEnabled({
        store: sourcePluginSettingsStore,
        host: sourcePluginControlHost,
        restartMonitor: restartMonitorWorkerForSourceSettings,
        reportError: reportRecoverableError,
      }, pluginId, enabled));
      sourcePluginSettingsUpdateQueue = update.catch(() => {});
      return update;
    },
    pickAsideHistoryFolder: async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory'],
        title: 'Aside 작업 기록 폴더 선택',
        message: '사용자가 직접 선택한 Aside 작업 폴더만 읽기 전용으로 연결합니다.',
      });
      if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true, settings: sourcePluginSettingsStore.snapshot() };
      const settings = sourcePluginSettingsStore.addAsideHistoryFolder(result.filePaths[0]);
      await restartMonitorWorkerForSourceSettings();
      return { ok: true, settings };
    },
    removeAsideHistoryFolder: async folder => {
      const settings = sourcePluginSettingsStore.removeAsideHistoryFolder(folder);
      await restartMonitorWorkerForSourceSettings();
      return { ok: true, settings };
    },
  });
  // A file attached in a chat pane: written under the app's data so the AI can open its path.
  handleTrusted('terminals:chat-attachment', payload => require('./src/chatAttachments').saveChatAttachment(userFile('chat-attachments'), payload));
  handleTrusted('phone:status', () => phoneWebStatus());
  handleTrusted('phone:trash-result', ({ requestId, error, value } = {}) => {
    phoneTrashRequests.get(requestId)?.(error, value);
  });
  handleTrusted('phone:set-enabled', async enabled => {
    if (!phoneWeb) throw new Error('Phone page is not available in this Whitebox.');
    await phoneWeb.setEnabled(Boolean(enabled));
    return phoneWebStatus();
  });
  handleTrusted('phone:push-remove', id => {
    phoneWeb?.push?.remove({ id: String(id || '') });
    return phoneWebStatus();
  });
  handleTrusted('terminals:review', payload => terminalReview.capture(payload));
  handleTrusted('terminals:completion-read', payload => terminalCompletions.read(payload));
  handleTrusted('terminals:collaboration', async payload => {
    if (!terminalCollaboration) terminalCollaboration = new (require('./src/terminalCollaboration').TerminalCollaboration)({ manager: () => terminalManager, viewers: terminalViewers, directory: userFile('terminal-collaboration'),
      // One process snapshot cache and one transcript index for review and
      // collaboration; separate instances re-read the same logs twice.
      monitor: terminalReview.monitor, completion: terminalReview.completion,
      backgroundSnapshot: () => lastSnapshot,
      onSlow: ({ ms, steps }) => reportRecoverableError('collaboration-slow', new Error(`panel refresh took ${ms}ms: ${steps.join(', ')}`)),
      onLog: entry => terminalLogHistory().remember(entry),
      isProviderVisible,
      accounts: new (require('./src/claudeAccounts').ClaudeAccounts)({ usage: () => require('./src/providerUsage').claudeProfileUsage(userFile('provider-usage.json')) }),
      accountSwitches: claudeAccountSwitches(),
      createTerminal: options => require('./bin/panel-provider').createWorkspaceTerminal(terminalManager, options, path.join(bridgeHome, '.whitebox', 'bin')),
      onTerminalClosed: terminal => {
        terminalReview?.forget(terminal.id);
        sendTerminal('terminals:state', { change: 'removed', session: terminal, sessions: visibleTerminalSessions(terminalManager.list()) });
      } });
    if (payload?.operation === 'sync') {
      const synced = terminalCompletions.update(await terminalCollaboration.sync(payload), payload.groups);
      phoneAlerts?.observe(synced);
      return synced;
    }
    if (payload?.operation === 'connect') return terminalCollaboration.connect(payload.groupId, payload.sourceId);
    if (payload?.operation === 'chat-providers') return terminalCollaboration.chatProviders(payload);
    if (payload?.operation === 'chat-code-policy' || payload?.operation === 'chat-code-lines') {
      if (!chatCodePolicy) chatCodePolicy = new (require('./src/chatCodePolicy').ChatCodePolicy)({ manager: () => terminalManager, conversation: () => terminalConversation(),
        providers: terminalCollaboration.providers, accounts: terminalCollaboration.accounts, cacheFile: userFile('chat-code-policy.json') });
      // A pulled-out window may ask only about its own terminal (targetId, checked above).
      const asked = { ...payload, id: typeof payload.targetId === 'string' && payload.targetId ? payload.targetId : payload.id };
      return payload.operation === 'chat-code-policy' ? chatCodePolicy.explain(asked) : chatCodePolicy.lines(asked);
    }
    if (payload?.operation === 'chat-start') return terminalCollaboration.chatStart(payload);
    if (payload?.operation === 'chat-start-cancel') return terminalCollaboration.chatStartCancel(payload);
    if (payload?.operation === 'chat-send') return terminalCollaboration.chatSend(payload);
    if (payload?.operation === 'chat-settings') return terminalCollaboration.chatSettings(payload);
    if (payload?.operation === 'chat-setting') return terminalCollaboration.chatSetting(payload);
    if (payload?.operation === 'chat-account-plan') return terminalCollaboration.accountPlan(payload);
    if (payload?.operation === 'chat-account-switch') return terminalCollaboration.accountSwitch(payload);
    if (payload?.operation === 'chat-account-back') return terminalCollaboration.accountBack(payload);
    if (payload?.operation === 'chat-account-reopen') return terminalCollaboration.accountReopen(payload);
    if (payload?.operation === 'chat-respond') return terminalCollaboration.chatRespond(payload);
    if (payload?.operation === 'chat-stop') return terminalCollaboration.chatStop(payload);
    if (payload?.operation === 'chat-code') return terminalCollaboration.chatCode(payload);
    if (payload?.operation === 'chat-cancel') return terminalCollaboration.chatCancel(payload);
    throw new Error('지원하지 않는 터미널 협업 요청입니다.');
  });
  // A chat pane reads the tail of its own terminal's Claude/Codex transcript.
  handleTrusted('terminals:conversation', payload => terminalConversation().read(payload));
  // The 5-hour and weekly limits of Codex and of every Claude profile. A slow profile comes back as loading.
  // Each Claude profile says whether the user hid it (Settings › 연결).
  handleTrusted('providers:usage', async () => claudeProfileVisibility().decorate(await require('./src/providerUsage').collectProviderUsage({ cacheFile: userFile('provider-usage.json') })));
  handleTrusted('providers:set-claude-profile-hidden', (id, hidden) => {
    const saved = claudeProfileVisibility().setHidden(id, hidden);
    // Every window that offers profiles follows at once, terminal windows too.
    sendTerminal('providers:claude-profile-visibility', saved);
    return saved;
  });
  // Claude's own sign-in for a profile that needs it, in a terminal of the main window.
  handleTrusted('terminals:claude-login', payload => require('./src/claudeLogin').openClaudeLoginTerminal(payload, { usage: require('./src/providerUsage').claudeProfileUsage(userFile('provider-usage.json')), manager: terminalManager, createTerminal: options => require('./bin/panel-provider').createWorkspaceTerminal(terminalManager, options, path.join(bridgeHome, '.whitebox', 'bin')) }));
  // An AI's question that Whitebox's own question hook holds (the popup), so a
  // chat pane can show it and answer it the same way the popup does.
  handleTrusted('attention:hook-questions', () => heldHookQuestions());
  handleTrusted('attention:hook-answer', payload => answerHookQuestion(payload));
  handleTrusted('terminals:conversation-older', payload => terminalConversation().older(payload));
  handleTrusted('terminals:conversation-detail', payload => terminalConversation().detail(payload));
  handleTrusted('terminals:jev-status', () => terminalReview.jev.status());
  handleTrusted('terminals:jev-reveal', () => ({ apiKey: terminalReview.jev.key() }));
  handleTrusted('terminals:jev-configure', payload => terminalReview.jev.configure(payload));
  handleTrusted('terminals:review-models', () => require('./src/terminalReviewSettings').reviewModelCatalog());
  handleTrusted('terminals:slash-commands', payload => slashCommandsFor(payload?.id, payload?.provider, payload?.providerPid));
  registerTerminalIpc({
    createTerminal: options => require('./bin/panel-provider').createWorkspaceTerminal(terminalManager, options, path.join(bridgeHome, '.whitebox', 'bin')),
    cmuxClient,
    onCmuxInventory: inventory => {
      monitorWorker?.postMessage({ type: 'cmux-sessions', sessions: cmuxObservedSessions() });
      cmuxMembership?.update(inventory.groups || [], lastSnapshot.sessions || []);
      backgroundQuestionnaire?.observe(visibleSnapshotSessions(lastSnapshot).sessions);
      sendSnapshot(visibleSnapshotSessions(lastSnapshot));
    },
    isCmuxEnabled: () => isSourcePluginEnabled(sourcePluginSettingsStore?.snapshot(), 'builtin.cmux'),
    ipcMain,
    requireTrustedSender,
    requireTerminalSender,
    onWindowResize: (id, cols, rows) => sendMainWindow('terminals:grid', { id, cols, rows }),
    trustedSender,
    manager: () => terminalManager,
    viewers: () => terminalViewers,
    groupStoreFile: userFile('terminal-groups.json'),
    isProviderVisible,
    listWslDistros,
    sendError: payload => sendTerminal('terminals:error', payload),
  });
  registerTerminalWindowIpc();
  registerTmuxIpc({ handleTrusted, controller: tmuxController, refresh: refreshMonitor });
  registerWorkspaceIpc({
    handleTrusted,
    list: listWorkspaces,
    add: async () => {
      const current = listWorkspaces();
      const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'], title: mainText('addWorkspaces') });
      if (result.canceled || !result.filePaths[0]) {
        return { canceled: true, workspaces: current, selected: null, alreadyAdded: false };
      }
      const selectedPath = path.resolve(result.filePaths[0]);
      const selectedKey = process.platform === 'win32' ? selectedPath.toLowerCase() : selectedPath;
      const alreadyAdded = current.some(item => {
        const itemPath = path.resolve(item.path);
        return (process.platform === 'win32' ? itemPath.toLowerCase() : itemPath) === selectedKey;
      });
      const workspaces = saveWorkspaces([
        ...current,
        { path: selectedPath, name: path.basename(selectedPath) },
      ]);
      const selected = workspaces.find(item => {
        const itemPath = path.resolve(item.path);
        return (process.platform === 'win32' ? itemPath.toLowerCase() : itemPath) === selectedKey;
      }) || { path: selectedPath, name: path.basename(selectedPath) };
      return { canceled: false, workspaces, selected, alreadyAdded };
    },
    remove: folder => saveWorkspaces(removeWorkspace(listWorkspaces(), folder)),
    pick: async () => {
      const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'], title: mainText('pickWorkspace') });
      return result.canceled ? null : result.filePaths[0];
    },
    openExternal: async target => {
      const value = webLink(target);
      if (!value) return { ok: false };
      await shell.openExternal(value);
      return { ok: true };
    },
    writeClipboard: value => {
      clipboard.writeText(String(value || '').slice(0, 8_000));
      return { ok: true };
    },
    bridgeCommand: provider => {
      const id = String(provider || '').toLowerCase();
      if (!['claude', 'codex', 'gemini', 'grok'].includes(id)) return { ok: false };
      const prefix = bridgeLauncher && bridgeLauncher.commandPrefix || 'whitebox';
      return { ok: true, command: `${prefix} run ${id}`, launcher: bridgeLauncher };
    },
    openOrigin: async session => {
      const provider = String(session && session.provider || '');
      const externalId = String(session && session.externalId || '');
      const clientKind = String(session && session.clientKind || '');
      if (provider === 'codex' && clientKind === 'codex-desktop' && /^[0-9a-f-]{20,80}$/i.test(externalId)) {
        await shell.openExternal(`codex://threads/${encodeURIComponent(externalId)}`);
        return { ok: true };
      }
      if (provider === 'claude' && clientKind === 'claude-desktop') {
        await shell.openExternal('claude://');
        return { ok: true };
      }
      return { ok: false };
    },
  });
  const popupManager = () => {
    if (!attentionPopupManager) throw new Error('권한·질문 팝업 기능이 아직 준비되지 않았습니다.');
    return attentionPopupManager;
  };
  ipcMain.handle('attention-popup:ready', (event, payload) => popupManager().handleReady(event, payload));
  ipcMain.handle('attention-popup:resize', (event, payload) => popupManager().handleResize(event, payload));
  ipcMain.handle('attention-popup:decide', (event, payload) => popupManager().handleDecide(event, payload));
  ipcMain.handle('attention-popup:dismiss', event => popupManager().handleDismiss(event));
  ipcMain.handle('attention-popup:open-main', event => popupManager().handleOpenMain(event));
  const requireTrayPopover = () => {
    if (!trayPopover) throw new Error('트레이 메뉴가 아직 준비되지 않았습니다.');
    return trayPopover;
  };
  ipcMain.handle('tray-popover:ready', event => requireTrayPopover().handleReady(event));
  ipcMain.handle('tray-popover:resize', (event, payload) => requireTrayPopover().handleResize(event, payload));
  ipcMain.handle('tray-popover:open-main', event => requireTrayPopover().handleOpenMain(event));
  ipcMain.handle('tray-popover:quit', event => requireTrayPopover().handleQuit(event));
  ipcMain.handle('tray-popover:dismiss', event => requireTrayPopover().handleDismiss(event));
}

registerIpcHandlers();

app.whenReady().then(async () => {
  installApplicationMenu();
  // Before any window exists, so every text input starts without substitutions.
  disableMacTextSubstitutions({ systemPreferences });
  // The person may ask macOS for less transparency while glass windows are open.
  let reduced = nativeTheme.prefersReducedTransparency;
  nativeTheme.on('updated', () => {
    if (nativeTheme.prefersReducedTransparency === reduced) return;
    reduced = nativeTheme.prefersReducedTransparency;
    if (appearance().look === 'glass') syncAppearance();
  });
  // A packaged app keeps its bundle icon, which macOS draws in its rounded
  // shape. Setting the raw square PNG here would replace that shape at launch.
  if (process.platform === 'darwin' && app.dock && !app.isPackaged) {
    const dockIcon = nativeImage.createFromPath(BRAND_ICON_PATH);
    if (!dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }
  if (!interimProfileGuardRequest) return;
  try {
    await registerWindowsShellIdentity({
      platform: process.platform,
      enabled: process.env.WHITEBOX_TEST_INSTANCE !== '1',
      executable: process.execPath,
      iconUri: app.isPackaged ? process.execPath : BRAND_WINDOWS_ICON_PATH,
      appId: APP_IDENTITY.windowsAppUserModelId,
      displayName: APP_IDENTITY.displayName,
    });
  } catch (error) {
    reportRecoverableError('windows-shell-identity', error);
  }
  hydratePlatformPath();
  brandProfileRecoveryInProgress = true;
  interimProfileGuard = await interimProfileGuardRequest;
  if (!interimProfileGuard.acquired) {
    brandProfileRecoveryInProgress = false;
    app.quit();
    return;
  }
  try {
    await recoverBrandRendererState();
  } catch (error) {
    brandRendererStateRecovered = false;
    reportRecoverableError('brand-renderer-state-recovery', error);
  }
  const runtimeSetup = setupRuntime();
  createWindow();
  brandProfileRecoveryInProgress = false;
  await runtimeSetup;
  app.on('activate', showMainWindow);
}).catch(error => {
  console.error(error);
  dialog.showErrorBox('Whitebox 시작 실패', 'Whitebox를 시작하지 못했습니다. 프로그램을 다시 실행해 주세요.');
  app.quit();
});

app.on('window-all-closed', () => {
  if (brandProfileRecoveryInProgress) return;
  if (process.platform === 'darwin') return;
  if (backgroundWorkloadCount()) {
    ensureBackgroundTray();
    return;
  }
  app.quit();
});

function quitCleanupTask(operation, action) {
  try {
    return Promise.resolve(action()).catch(error => reportRecoverableError(`before-quit:${operation}`, error));
  } catch (error) {
    reportRecoverableError(`before-quit:${operation}`, error);
    return Promise.resolve();
  }
}

async function cleanupBeforeQuit() {
  await Promise.all([
    quitCleanupTask('agent-runner', () => runner && runner.dispose())
      .then(result => reportAgentRunnerCleanupErrors('before-quit:agent-runner', result)),
    quitCleanupTask('attention-notifier', () => attentionNotifier && attentionNotifier.dispose()),
    quitCleanupTask('attention-activation', () => attentionActivationCoordinator && attentionActivationCoordinator.dispose()),
    quitCleanupTask('attention-popup-manager', () => attentionPopupManager && attentionPopupManager.dispose()),
    quitCleanupTask('attention-hook-server', () => attentionHookServer && attentionHookServer.dispose()),
    quitCleanupTask('source-plugin-controls', () => sourcePluginControlHost && sourcePluginControlHost.dispose()),
    quitCleanupTask('source-plugin-refresh-timer', () => {
      if (sourcePluginRefreshTimer) clearInterval(sourcePluginRefreshTimer);
      sourcePluginRefreshTimer = null;
    }),
    quitCleanupTask('startup-update-retry-timer', () => {
      if (startupUpdateRetryTimer) clearTimeout(startupUpdateRetryTimer);
      updateManager?.stopPeriodicChecks();
      startupUpdateRetryTimer = null;
    }),
    quitCleanupTask('interim-profile-guard', () => {
      const release = interimProfileGuard?.release?.();
      interimProfileGuard = null;
      return release;
    }),
    quitCleanupTask('phone-web', () => phoneWeb && phoneWeb.dispose()),
    quitCleanupTask('terminal-manager', () => {
      if (terminalManager instanceof TerminalHostClient) return terminalManager.dispose({ shutdownIfIdle: true });
      if (terminalManager) return terminalManager.dispose({ preserveSessions: true });
      return null;
    }),
    quitCleanupTask('monitor-worker', () => {
      if (!monitorWorker) return;
      const worker = monitorWorker;
      monitorWorker = null;
      return stopMonitorWorkerGracefully(worker);
    }),
    quitCleanupTask('process-scan-worker', () => require('./src/processMonitor').disposeProcessScanWorkers()),
    quitCleanupTask('monitor-restart-timer', () => {
      if (monitorWorkerRestartTimer) clearTimeout(monitorWorkerRestartTimer);
      monitorWorkerRestartTimer = null;
    }),
  ]);
}

app.on('before-quit', event => {
  if (preventQuitDuringUpdateHelperCancellation(event)) return;
  isQuitting = true;
  terminalLogs?.flush();
  if (quitCleanupComplete) return;
  event.preventDefault();
  if (quitCleanupPromise) return;
  quitCleanupPromise = cleanupBeforeQuit()
    .catch(error => reportRecoverableError('before-quit-cleanup', error))
    .then(() => {
      quitCleanupComplete = true;
      setImmediate(() => app.quit());
    });
});

app.on('will-quit', () => {
  trayPopover?.dispose();
  trayPopover = null;
  if (backgroundTray) backgroundTray.destroy();
  backgroundTray = null;
});
}
