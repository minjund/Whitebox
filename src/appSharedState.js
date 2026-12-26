'use strict';

const path = require('path');
const { resolveUserDataPath } = require('./appIdentity');

const DEV_TMUX_SOCKET = 'whitebox-dev';
// The installed app's phone page takes the first free port of 7790-7799.
const DEV_PHONE_PORT = 7800;
// Names the terminal of the Whitebox that a process was started from.
const INHERITED_TERMINAL_ENV = Object.freeze([
  'WHITEBOX_SURFACE_ID', 'WHITEBOX_PANEL_DIRECTORY', 'WHITEBOX_PANEL_BRIDGE_ACTIVE',
]);

/**
 * The dev app's profile, in the shape of selectBrandUserData(). It has no
 * legacy path and one path for everything, so nothing is searched for,
 * migrated or guarded on behalf of the installed app.
 */
function devUserData(identity, options = {}) {
  const dataPath = resolveUserDataPath(identity, options);
  return { path: dataPath, currentPath: dataPath, runtimePath: dataPath, source: 'dev', legacyPath: '', errors: [] };
}

/**
 * What the apps would otherwise share outside their data folders. Installed
 * apps get today's values. The dev app keeps its launchers and bridge file in
 * its own data folder and leaves the hooks in the AI CLI settings to the
 * installed app: those files hold one Whitebox entry per event, so a second
 * app could only replace it.
 */
function resolveSharedState(identity, options = {}) {
  const env = options.env || process.env;
  const pathModule = options.pathModule || path;
  const platform = options.platform || process.platform;
  const { home, userDataPath } = options;
  const override = env.WHITEBOX_BRIDGE_HOME || env.LOADTOAGENT_BRIDGE_HOME;
  if (!identity.isDev) {
    return { bridgeHome: override || home, installsCliHooks: true, phonePort: 0, terminalHost: {}, launcherPrefix: '' };
  }
  const bridgeHome = override || userDataPath;
  return {
    bridgeHome,
    installsCliHooks: false,
    phonePort: DEV_PHONE_PORT,
    terminalHost: { launcherHome: bridgeHome, tmuxSocket: DEV_TMUX_SOCKET },
    // The dev `whitebox` command must reach this app from any terminal.
    launcherPrefix: launcherPrefix({
      WHITEBOX_BRIDGE_FILE: pathModule.join(bridgeHome, '.whitebox', 'bridge.json'),
      WHITEBOX_PANEL_DIRECTORY: pathModule.join(userDataPath, 'terminal-collaboration'),
    }, platform),
  };
}

function launcherPrefix(values, platform) {
  return Object.entries(values).map(([key, value]) => (platform === 'win32'
    ? `set "${key}=${value}"\r\n`
    : `${key}='${value.replace(/'/g, `'"'"'`)}' `)).join('');
}

/**
 * `npm start` is often typed in a terminal of the installed Whitebox. Drop that
 * terminal's identity and the installed app's launchers from the environment,
 * or the dev app's AI processes would act for that terminal.
 */
function leaveParentWhitebox(identity, options = {}) {
  if (!identity.isDev) return;
  const { env, home } = options;
  for (const key of INHERITED_TERMINAL_ENV) delete env[key];
  if (!env.PATH) return;
  const launchers = path.resolve(home, '.whitebox', 'bin');
  env.PATH = env.PATH.split(path.delimiter).filter(entry => !entry || path.resolve(entry) !== launchers).join(path.delimiter);
}

module.exports = { devUserData, leaveParentWhitebox, resolveSharedState };
