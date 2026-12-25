'use strict';

// What makes the development app recognizable in its windows: "Whitebox Dev" in
// titles and a marker inside the pages. The identity module decides whether
// this is the development app; for any other identity nothing here runs.
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const INSTALLED_NAME = 'Whitebox';

function devTitle(identity, title) {
  const text = String(title || '');
  if (!identity.isDev) return text;
  const name = identity.displayName;
  if (text === name || text.startsWith(`${name} · `) || text.endsWith(` · ${name}`)) return text;
  if (!text || text === INSTALLED_NAME) return name;
  if (text.startsWith(`${INSTALLED_NAME} · `)) return `${name}${text.slice(INSTALLED_NAME.length)}`;
  return `${text} · ${name}`;
}

// Read straight from the files: no git process on the way to showing a window.
function readGitBranch(root, fileSystem = fs) {
  try {
    let gitDirectory = path.join(root, '.git');
    if (!fileSystem.statSync(gitDirectory).isDirectory()) {
      // A worktree keeps a file that points at its git directory.
      const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(fileSystem.readFileSync(gitDirectory, 'utf8'));
      if (!pointer) return '';
      gitDirectory = path.resolve(root, pointer[1]);
    }
    const head = fileSystem.readFileSync(path.join(gitDirectory, 'HEAD'), 'utf8').trim();
    const branch = /^ref:\s*refs\/heads\/(.+)$/.exec(head);
    if (branch) return branch[1];
    return /^[0-9a-f]{40,}$/i.test(head) ? head.slice(0, 7) : '';
  } catch {
    return '';
  }
}

function pageOf(identity, url) {
  let file;
  try { file = path.resolve(fileURLToPath(url)); } catch { return ''; }
  const renderer = path.join(identity.sourcePath, 'renderer');
  if (path.dirname(file).toLowerCase() !== renderer.toLowerCase()) return '';
  return path.basename(file);
}

function markPage(identity, contents, report) {
  const page = pageOf(identity, contents.getURL());
  const failed = error => report(error);
  if (page === 'tray-popover.html') {
    contents.executeJavaScript(`document.querySelector('.name').textContent = ${JSON.stringify(identity.displayName)};`).catch(failed);
    return;
  }
  if (page !== 'index.html' && page !== 'detached.html') return;
  const info = { path: identity.sourcePath, branch: readGitBranch(identity.sourcePath) };
  try {
    const renderer = path.join(identity.sourcePath, 'renderer');
    const styles = fs.readFileSync(path.join(renderer, 'dev-marker.css'), 'utf8');
    const script = fs.readFileSync(path.join(renderer, 'dev-marker.js'), 'utf8');
    contents.insertCSS(styles).catch(failed);
    contents.executeJavaScript(`${script}\n;window.WhiteboxDevMarker(${JSON.stringify(info)});`).catch(failed);
  } catch (error) {
    failed(error);
  }
}

function markWindow(identity, window, report) {
  const setTitle = window.setTitle.bind(window);
  window.setTitle = title => setTitle(devTitle(identity, title));
  window.setTitle(window.getTitle());
  // A page's own <title> would otherwise replace the window title.
  window.on('page-title-updated', (event, title) => {
    event.preventDefault();
    window.setTitle(title);
  });
  window.webContents.on('did-finish-load', () => markPage(identity, window.webContents, report));
}

/** Call once, before the first window is made. */
function installDevAppearance({ app, identity, report = () => {} }) {
  if (!identity.isDev) return false;
  app.on('browser-window-created', (_event, window) => markWindow(identity, window, report));
  return true;
}

module.exports = { installDevAppearance, devTitle, readGitBranch };
