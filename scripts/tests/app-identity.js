'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { resolveAppIdentity, resolveUserDataPath } = require('../../src/appIdentity');
const { WINDOWS_APP_USER_MODEL_ID } = require('../../src/windowsShellIdentity');

function withRoot(git, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-app-identity-'));
  try {
    if (git === 'directory') fs.mkdirSync(path.join(root, '.git'));
    if (git === 'file') fs.writeFileSync(path.join(root, '.git'), 'gitdir: /elsewhere/.git/worktrees/x\n');
    return run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function assertInstalledIdentity(identity, root, platform) {
  const png = path.join(root, 'build', 'icon.png');
  const ico = path.join(root, 'build', 'icon.ico');
  assert.deepEqual(identity, {
    isDev: false,
    displayName: 'Whitebox',
    dataFolderName: 'Whitebox',
    windowsAppUserModelId: WINDOWS_APP_USER_MODEL_ID,
    icons: { png, ico, window: platform === 'win32' ? ico : png },
    sourcePath: '',
  });
}

function addDevIcons(root) {
  const folder = path.join(root, 'assets', 'dev');
  fs.mkdirSync(folder, { recursive: true });
  for (const name of ['icon.png', 'icon.ico']) fs.writeFileSync(path.join(folder, name), '');
  return folder;
}

function registerAppIdentityTests({ test }) {
  test('git 체크아웃과 워크트리에서 띄운 앱은 Whitebox Dev로 구분한다', () => {
    for (const git of ['directory', 'file']) withRoot(git, root => {
      const identity = resolveAppIdentity({ isPackaged: false, appRoot: root, platform: 'darwin' });
      assert.equal(identity.isDev, true, git);
      assert.equal(identity.displayName, 'Whitebox Dev');
      assert.equal(identity.dataFolderName, 'Whitebox Dev');
      assert.equal(identity.windowsAppUserModelId, 'com.wincube.whitebox.dev');
      assert.equal(identity.sourcePath, root);
    });
  });

  test('설치된 앱과 npm 설치 앱의 이름·앱 ID·아이콘은 그대로다', () => {
    for (const platform of ['darwin', 'win32', 'linux']) {
      withRoot('', root => {
        addDevIcons(root);
        assertInstalledIdentity(resolveAppIdentity({ isPackaged: false, appRoot: root, platform }), root, platform);
      });
      withRoot('directory', root => {
        addDevIcons(root);
        assertInstalledIdentity(resolveAppIdentity({ isPackaged: true, appRoot: root, platform }), root, platform);
        assert.equal(resolveAppIdentity({ appRoot: root, platform }).isDev, false, '패키징 여부를 모르면 개발 앱이 아니다');
      });
    }
  });

  test('개발 앱 판정은 main.js의 설치 유형 source와 같다', () => {
    const main = fs.readFileSync(require.resolve('../../main.js'), 'utf8');
    const source = main.match(/^function installationType\(\) \{[\s\S]*?^\}/m)[0];
    for (const isPackaged of [true, false]) for (const git of ['', 'directory', 'file']) withRoot(git, root => {
      const type = vm.runInNewContext(`${source}\ninstallationType();`, { app: { isPackaged }, fs, path, __dirname: root });
      assert.equal(resolveAppIdentity({ isPackaged, appRoot: root }).isDev, type === 'source', `${isPackaged}/${git}`);
    });
  });

  test('개발용 아이콘이 없으면 파일마다 기존 아이콘으로 돌아간다', () => withRoot('file', root => {
    const icons = platform => resolveAppIdentity({ isPackaged: false, appRoot: root, platform }).icons;
    const png = path.join(root, 'build', 'icon.png');
    const ico = path.join(root, 'build', 'icon.ico');
    assert.deepEqual(icons('darwin'), { png, ico, window: png });
    const dev = addDevIcons(root);
    const devPng = path.join(dev, 'icon.png');
    const devIco = path.join(dev, 'icon.ico');
    assert.deepEqual(icons('darwin'), { png: devPng, ico: devIco, window: devPng });
    assert.deepEqual(icons('win32'), { png: devPng, ico: devIco, window: devIco });
    fs.rmSync(devIco);
    assert.deepEqual(icons('win32'), { png: devPng, ico, window: ico });
  }));

  test('WHITEBOX_TEST_INSTANCE는 앱 구분을 바꾸지 않는다', () => {
    const previous = process.env.WHITEBOX_TEST_INSTANCE;
    try {
      for (const git of ['', 'file']) withRoot(git, root => {
        delete process.env.WHITEBOX_TEST_INSTANCE;
        const normal = resolveAppIdentity({ isPackaged: false, appRoot: root });
        process.env.WHITEBOX_TEST_INSTANCE = '1';
        assert.deepEqual(resolveAppIdentity({ isPackaged: false, appRoot: root }), normal);
      });
    } finally {
      if (previous === undefined) delete process.env.WHITEBOX_TEST_INSTANCE;
      else process.env.WHITEBOX_TEST_INSTANCE = previous;
    }
  });

  test('개발 앱은 직접 지정한 데이터 폴더를 쓰되 본 앱 폴더는 쓰지 않는다', () => withRoot('file', root => {
    const dev = resolveAppIdentity({ isPackaged: false, appRoot: root });
    const appDataPath = path.join(root, 'Application Support');
    const devPath = path.join(appDataPath, 'Whitebox Dev');
    const select = userDataPath => resolveUserDataPath(dev, { appDataPath, userDataPath });
    for (const name of ['Whitebox', 'whitebox', 'whitebox-ai', 'loadtoagent', 'LoadToAgent', 'Whitebox Dev']) {
      assert.equal(select(path.join(appDataPath, name)), devPath, name);
    }
    for (const explicit of [path.join(root, 'profile', 'Whitebox'), path.join(appDataPath, 'custom')]) {
      assert.equal(select(explicit), explicit);
    }
    if (process.platform === 'win32') return;
    fs.mkdirSync(path.join(appDataPath, 'Whitebox'), { recursive: true });
    fs.symlinkSync(appDataPath, path.join(root, 'linked-parent'));
    fs.symlinkSync(path.join(appDataPath, 'Whitebox'), path.join(root, 'linked-profile'));
    assert.equal(select(path.join(root, 'linked-parent', 'Whitebox')), devPath);
    assert.equal(select(path.join(root, 'linked-profile')), devPath);
  }));

  test('설치된 앱의 데이터 폴더는 어떤 경로든 바꾸지 않는다', () => withRoot('', root => {
    const installed = resolveAppIdentity({ isPackaged: true, appRoot: root });
    for (const name of ['Whitebox', 'whitebox-ai', 'loadtoagent', 'Whitebox Dev', 'custom']) {
      const userDataPath = path.join(root, name);
      assert.equal(resolveUserDataPath(installed, { appDataPath: root, userDataPath }), userDataPath);
    }
  }));
}

module.exports = { registerAppIdentityTests };
