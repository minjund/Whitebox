'use strict';

const fs = require('fs');
const path = require('path');
const { WINDOWS_APP_USER_MODEL_ID } = require('./windowsShellIdentity');
const { LEGACY_USER_DATA_NAMES } = require('./brandMigration');

const PRODUCT_NAME = 'Whitebox';
// Electron names the data folder after the app, so this is both.
const DEV_PRODUCT_NAME = 'Whitebox Dev';
const DEV_WINDOWS_APP_USER_MODEL_ID = `${WINDOWS_APP_USER_MODEL_ID}.dev`;
// Folders that belong to the installed app: its own, the one Electron derives
// from package.json before setName(), and those of the retired product name.
const INSTALLED_USER_DATA_NAMES = new Set(
  [PRODUCT_NAME, 'whitebox-ai', ...LEGACY_USER_DATA_NAMES].map(name => name.toLowerCase()),
);

/**
 * The one place that decides whether this is the development app: unpackaged
 * code running from a git checkout or worktree (where .git is a file). It
 * depends only on which code runs. WHITEBOX_TEST_INSTANCE and an explicit data
 * folder do not change it, so test runs of a checkout look like the dev app.
 */
function resolveAppIdentity(options = {}) {
  const fileSystem = options.fileSystem || fs;
  const pathModule = options.pathModule || path;
  const platform = options.platform || process.platform;
  const appRoot = pathModule.resolve(options.appRoot);
  const isDev = options.isPackaged === false && fileSystem.existsSync(pathModule.join(appRoot, '.git'));

  const icon = name => {
    const brand = pathModule.join(appRoot, 'build', name);
    if (!isDev) return brand;
    const dev = pathModule.join(appRoot, 'assets', 'dev', name);
    return fileSystem.existsSync(dev) ? dev : brand;
  };
  const png = icon('icon.png');
  const ico = icon('icon.ico');
  const displayName = isDev ? DEV_PRODUCT_NAME : PRODUCT_NAME;

  return Object.freeze({
    isDev,
    displayName,
    dataFolderName: displayName,
    windowsAppUserModelId: isDev ? DEV_WINDOWS_APP_USER_MODEL_ID : WINDOWS_APP_USER_MODEL_ID,
    icons: Object.freeze({ png, ico, window: platform === 'win32' ? ico : png }),
    sourcePath: isDev ? appRoot : '',
  });
}

/**
 * The data folder to use, given the one Electron currently reports. Installed
 * apps keep it unchanged. The dev app keeps an explicitly chosen folder too,
 * but never one of the installed app's folders, also not through a linked path.
 */
function resolveUserDataPath(identity, options = {}) {
  const pathModule = options.pathModule || path;
  const { appDataPath, userDataPath } = options;
  if (!identity.isDev) return userDataPath;
  const real = value => {
    try { return (options.fileSystem || fs).realpathSync(value); } catch { return pathModule.resolve(value); }
  };
  const parent = real(appDataPath).toLowerCase();
  const installed = [pathModule.resolve(userDataPath), real(userDataPath)].some(candidate => (
    real(pathModule.dirname(candidate)).toLowerCase() === parent
    && INSTALLED_USER_DATA_NAMES.has(pathModule.basename(candidate).toLowerCase())));
  return installed ? pathModule.join(appDataPath, identity.dataFolderName) : userDataPath;
}

module.exports = { resolveAppIdentity, resolveUserDataPath };
