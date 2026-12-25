'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resolveAppIdentity } = require('../../src/appIdentity');
const { installDevAppearance, devTitle, readGitBranch } = require('../../src/devAppearance');

const checkout = path.resolve(__dirname, '..', '..');

function fakeWindow(title, page) {
  const window = new EventEmitter();
  let current = title;
  window.getTitle = () => current;
  window.setTitle = value => { current = value; };
  window.webContents = new EventEmitter();
  window.injected = [];
  window.webContents.getURL = () => `${pathToFileURL(path.join(checkout, 'renderer', page)).href}?terminal=a`;
  window.webContents.insertCSS = async css => { window.injected.push(css); };
  window.webContents.executeJavaScript = async code => { window.injected.push(code); };
  return window;
}

function open(identity, title, page) {
  const app = new EventEmitter();
  installDevAppearance({ app, identity });
  const window = fakeWindow(title, page);
  app.emit('browser-window-created', {}, window);
  window.webContents.emit('did-finish-load');
  return window;
}

// A page title replaces the window title unless the event is cancelled.
function loadTitle(window, title) {
  let cancelled = false;
  window.emit('page-title-updated', { preventDefault: () => { cancelled = true; } }, title);
  if (!cancelled) window.setTitle(title);
  return window.getTitle();
}

function registerDevAppearanceTests({ test }) {
  const dev = resolveAppIdentity({ isPackaged: false, appRoot: checkout });

  test('개발 앱은 창 제목에 Whitebox Dev를 쓰고 페이지 제목이 바꾸지 못한다', () => {
    const main = open(dev, 'Whitebox · AI 작업 도우미', 'index.html');
    assert.equal(main.getTitle(), 'Whitebox Dev · AI 작업 도우미');
    assert.equal(loadTitle(main, 'Whitebox · AI Work Assistant'), 'Whitebox Dev · AI Work Assistant');
    const terminal = open(dev, 'zsh', 'detached.html');
    assert.equal(terminal.getTitle(), 'zsh · Whitebox Dev');
    terminal.setTitle('build');
    assert.equal(terminal.getTitle(), 'build · Whitebox Dev');
    assert.equal(loadTitle(terminal, terminal.getTitle()), 'build · Whitebox Dev');
    assert.equal(devTitle(dev, 'Whitebox · 3 background tasks'), 'Whitebox Dev · 3 background tasks');
    assert.equal(devTitle(dev, 'Whitebox'), 'Whitebox Dev');
  });

  test('개발 앱의 본 창과 분리된 터미널 창에만 개발 표시를 넣는다', () => {
    for (const page of ['index.html', 'detached.html']) {
      const code = open(dev, 'Whitebox', page).injected.join('\n');
      assert.match(code, /\.wb-dev-marker/, page);
      assert.ok(code.includes(`window.WhiteboxDevMarker(${JSON.stringify({ path: checkout, branch: readGitBranch(checkout) })});`), page);
    }
    assert.deepEqual(open(dev, 'Whitebox', 'attention-popup.html').injected, []);
    assert.match(open(dev, 'Whitebox', 'tray-popover.html').injected.join(''), /"Whitebox Dev"/);
  });

  test('설치된 앱과 npm 설치 앱은 제목·화면·아이콘이 그대로다', () => {
    const npm = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-dev-appearance-'));
    try {
      for (const identity of [
        resolveAppIdentity({ isPackaged: true, appRoot: checkout }),
        resolveAppIdentity({ isPackaged: false, appRoot: npm }),
      ]) {
        const app = new EventEmitter();
        assert.equal(installDevAppearance({ app, identity }), false);
        assert.equal(app.listenerCount('browser-window-created'), 0);
        for (const title of ['Whitebox · AI 작업 도우미', 'zsh', 'Whitebox · 3 background tasks']) assert.equal(devTitle(identity, title), title);
        assert.deepEqual([identity.icons.png, identity.icons.ico].map(file => path.basename(path.dirname(file))), ['build', 'build']);
      }
    } finally {
      fs.rmSync(npm, { recursive: true, force: true });
    }
  });

  test('개발 앱 아이콘은 assets/dev의 별도 파일이고 main.js가 그 판정을 쓴다', () => {
    assert.equal(dev.icons.png, path.join(checkout, 'assets', 'dev', 'icon.png'));
    assert.equal(dev.icons.ico, path.join(checkout, 'assets', 'dev', 'icon.ico'));
    for (const name of ['icon.png', 'icon.ico']) {
      assert.equal(fs.readFileSync(path.join(checkout, 'assets', 'dev', name))
        .equals(fs.readFileSync(path.join(checkout, 'build', name))), false, name);
    }
    const main = fs.readFileSync(path.join(checkout, 'main.js'), 'utf8');
    assert.match(main, /const \{ png: BRAND_ICON_PATH, ico: BRAND_WINDOWS_ICON_PATH, window: BRAND_WINDOW_ICON_PATH \} = APP_IDENTITY\.icons;/);
    assert.match(main, /installDevAppearance\(\{ app, identity: APP_IDENTITY,/);
    assert.match(main, /setToolTip\(devTitle\(APP_IDENTITY, mainText\('trayTooltip'/);
  });

  test('브랜치는 일반 체크아웃과 워크트리의 git 파일에서 읽는다', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-dev-branch-'));
    try {
      const plain = path.join(root, 'plain');
      fs.mkdirSync(path.join(plain, '.git'), { recursive: true });
      fs.writeFileSync(path.join(plain, '.git', 'HEAD'), 'ref: refs/heads/feature/one\n');
      assert.equal(readGitBranch(plain), 'feature/one');
      fs.writeFileSync(path.join(plain, '.git', 'HEAD'), `${'ab12'.repeat(10)}\n`);
      assert.equal(readGitBranch(plain), 'ab12ab1');
      const worktree = path.join(root, 'worktree');
      fs.mkdirSync(path.join(root, 'metadata'));
      fs.mkdirSync(worktree);
      fs.writeFileSync(path.join(worktree, '.git'), 'gitdir: ../metadata\n');
      fs.writeFileSync(path.join(root, 'metadata', 'HEAD'), 'ref: refs/heads/two\n');
      assert.equal(readGitBranch(worktree), 'two');
      assert.equal(readGitBranch(root), '');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

module.exports = { registerDevAppearanceTests };
