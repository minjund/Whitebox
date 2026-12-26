'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, ipcMain, screen, nativeTheme } = require('electron');
const { AttentionPopupManager } = require('../src/attentionPopupManager');

const root = path.resolve(__dirname, '..');
const temporaryUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-popup-e2e-'));
app.setPath('userData', temporaryUserData);
app.commandLine.appendSwitch('disable-gpu');

function waitFor(check, timeoutMs = 8_000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const poll = async () => {
      let value;
      try { value = await check(); } catch (error) { reject(error); return; }
      if (value) { resolve(value); return; }
      if (Date.now() - startedAt >= timeoutMs) { reject(new Error('Attention popup integration timed out.')); return; }
      setTimeout(poll, 30);
    };
    poll();
  });
}

async function run() {
  await app.whenReady();
  const decisions = [];
  const openedInMain = [];
  let finishOldRevision = null;
  const manager = new AttentionPopupManager({
    BrowserWindow,
    screen,
    preloadPath: path.join(root, 'attention-popup-preload.js'),
    htmlPath: path.join(root, 'renderer', 'attention-popup.html'),
    enabled: true,
    onDecide: (request, decision) => {
      decisions.push({ request, decision });
      if (request.id === 'revision-race' && request.body === 'old revision') {
        return new Promise(resolve => { finishOldRevision = resolve; });
      }
      return { ok: true };
    },
    onDismiss: () => ({ ok: true }),
    onOpenMain: request => {
      openedInMain.push(request.id);
      return { ok: true };
    },
  });
  ipcMain.handle('attention-popup:ready', (event, payload) => manager.handleReady(event, payload));
  ipcMain.handle('attention-popup:resize', (event, payload) => manager.handleResize(event, payload));
  ipcMain.handle('attention-popup:decide', (event, payload) => manager.handleDecide(event, payload));
  ipcMain.handle('attention-popup:dismiss', event => manager.handleDismiss(event));
  ipcMain.handle('attention-popup:open-main', event => manager.handleOpenMain(event));

  manager.reconcile('e2e', [
    {
      id: 'permission', type: 'permission', provider: 'Codex', project: 'project-alpha', projectPath: 'D:\\winCudeProject\\oneForAll\\project-alpha',
      title: '권한 요청', body: '', detail: 'npm test -- --runInBand', toolLabel: 'Bash',
      meta: '#Tzi', openMain: true, openMainLabel: '터미널로 이동', dismissible: false,
      permissionSuggestions: [{ id: 'always-npm-test', label: '항상 허용 `npm test`', description: '이 명령 패턴에 다시 묻지 않습니다.' }],
    },
    {
      id: 'question', type: 'question', provider: 'Claude', project: 'mediagw',
      title: '실행 환경 선택', body: '작업을 계속하려면 답변이 필요합니다.', canDeny: true,
      denyLabel: '거부', openMain: true, openMainLabel: '터미널로 이동',
      questions: [{
        id: 'environment', header: '실행 환경', question: '어디서 실행할까요?', allowOther: true,
        options: [{ id: 'windows', value: 'Windows', label: 'Windows' }, { id: 'wsl', value: 'WSL', label: 'WSL' }],
      }],
    },
  ]);
  await waitFor(() => [...manager.windows.values()].every(entry => entry.ready && entry.presented));
  const workArea = screen.getPrimaryDisplay().workArea;
  for (const entry of manager.windows.values()) {
    const bounds = entry.window.getBounds();
    assert.ok(bounds.x >= workArea.x && bounds.y >= workArea.y);
    assert.ok(bounds.x + bounds.width <= workArea.x + workArea.width);
    assert.ok(bounds.y + bounds.height <= workArea.y + workArea.height);
  }

  const questionEntry = manager.windows.get('e2e\u0000question');
  await waitFor(() => questionEntry.window.webContents.executeJavaScript(`document.querySelector('#popupCard').dataset.type === 'question' && document.querySelectorAll('.popup-option').length >= 2`));
  await questionEntry.window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await waitFor(() => questionEntry.height >= 180);
  assert.equal(questionEntry.window.getBounds().width, Math.min(400, Math.floor(workArea.width * 0.9)), 'question popup is wide enough for readable lines (WCAG 1.4.8, Baymard line length)');
  assert.ok(questionEntry.window.getBounds().height <= 600, 'long questionnaires stay in the corner and scroll');
  const artifactDirectory = path.join(root, 'artifacts');
  fs.mkdirSync(artifactDirectory, { recursive: true });
  const questionImage = await questionEntry.window.webContents.capturePage();
  const questionScreenshot = path.join(artifactDirectory, 'attention-popup-question.png');
  fs.writeFileSync(questionScreenshot, questionImage.toPNG());

  const permissionEntry = manager.windows.get('e2e\u0000permission');
  await waitFor(() => permissionEntry.height > 180);
  const permissionUi = await permissionEntry.window.webContents.executeJavaScript(`(() => {
    const card = document.querySelector('#popupCard');
    const group = document.querySelector('.permission-actions');
    const suggestion = document.querySelector('.popup-button.suggestion');
    const suggestionDescriptionId = suggestion?.getAttribute('aria-describedby') || '';
    return {
      role: card?.getAttribute('role'),
      describedBy: card?.getAttribute('aria-describedby'),
      title: document.querySelector('.popup-title')?.textContent,
      tool: document.querySelector('.popup-tool-pill')?.textContent,
      meta: document.querySelector('.popup-meta')?.textContent,
      project: document.querySelector('.popup-project')?.textContent,
      projectPath: document.querySelector('.popup-project')?.title,
      command: document.querySelector('.popup-command')?.textContent,
      groupRole: group?.getAttribute('role'),
      groupLabel: group?.getAttribute('aria-label'),
      buttons: [...group.querySelectorAll('.popup-button')].map(button => button.getAttribute('aria-label') || button.textContent.trim()),
      suggestionDescriptionId,
      suggestionDescription: suggestionDescriptionId ? document.getElementById(suggestionDescriptionId)?.textContent : '',
      errorRole: document.querySelector('.popup-error')?.getAttribute('role'),
    };
  })()`, true);
  assert.deepStrictEqual(permissionUi, {
    role: 'dialog',
    describedBy: 'popupCommand',
    title: '권한 요청',
    tool: 'Bash',
    meta: '#Tzi',
    project: 'project-alpha',
    projectPath: 'D:\\winCudeProject\\oneForAll\\project-alpha',
    command: 'npm test -- --runInBand',
    groupRole: 'group',
    groupLabel: '권한 선택',
    buttons: ['허용', '거부', '항상 허용 `npm test`', '터미널로 이동'],
    suggestionDescriptionId: 'permissionSuggestionDescription0',
    suggestionDescription: '이 명령 패턴에 다시 묻지 않습니다.',
    errorRole: 'alert',
  });
  const permissionImage = await permissionEntry.window.webContents.capturePage();
  const permissionScreenshot = path.join(artifactDirectory, 'attention-popup-permission.png');
  fs.writeFileSync(permissionScreenshot, permissionImage.toPNG());

  assert.equal(permissionEntry.window.getBounds().width, Math.min(400, Math.floor(workArea.width * 0.9)));
  assert.ok(permissionEntry.window.getBounds().height < 320, 'ordinary approval remains compact');
  nativeTheme.themeSource = 'light';
  await waitFor(() => permissionEntry.window.webContents.executeJavaScript("getComputedStyle(document.querySelector('.popup-card')).backgroundColor === 'rgb(255, 255, 255)'", true));
  const lightImage = await waitFor(async () => {
    const image = await permissionEntry.window.webContents.capturePage(), size = image.getSize();
    const offset = (30 * size.width + size.width - 5) * 4, pixel = image.toBitmap().subarray(offset, offset + 3);
    return [...pixel].every(channel => channel > 240) ? image : null;
  });
  fs.writeFileSync(path.join(artifactDirectory, 'attention-popup-permission-light.png'), lightImage.toPNG());
  nativeTheme.themeSource = 'dark';

  const longCommand = Array.from({ length: 80 }, (_, index) => `line ${index}: npm test -- --filter='한글 명령 ${index}'`).join('\n');
  manager.upsert({ id: 'long-command', type: 'permission', provider: 'Codex', title: '긴 명령 확인', detail: longCommand, openMain: true }, 'overflow');
  await waitFor(() => [...manager.windows.values()].some(entry => entry.record.request.id === 'long-command' && entry.ready && entry.presented));
  const longEntry = [...manager.windows.values()].find(entry => entry.record.request.id === 'long-command');
  const commandLayout = await longEntry.window.webContents.executeJavaScript(`(() => {
    const command = document.querySelector('.popup-command'); command.focus(); command.scrollTop = command.scrollHeight;
    return { text: command.textContent, height: command.clientHeight, overflow: command.scrollHeight > command.clientHeight, scrolled: command.scrollTop > 0, focused: document.activeElement === command, cardHeight: document.querySelector('.popup-card').getBoundingClientRect().height };
  })()`, true);
  assert.equal(commandLayout.text, longCommand, 'the complete command is retained');
  assert.ok(commandLayout.height <= 112 && commandLayout.overflow && commandLayout.scrolled && commandLayout.focused, 'long commands scroll and accept keyboard focus');
  assert.ok(commandLayout.cardHeight <= 600 && longEntry.window.getBounds().height <= 600, 'long content cannot create an oversized window');
  manager.remove('overflow', 'long-command');

  const questionUi = await questionEntry.window.webContents.executeJavaScript(`(() => {
    const card = document.querySelector('#popupCard');
    const group = document.querySelector('.question-actions');
    return {
      describedBy: card?.getAttribute('aria-describedby'),
      groupRole: group?.getAttribute('role'),
      groupLabel: group?.getAttribute('aria-label'),
      buttons: [...group.querySelectorAll('.popup-button')].map(button => button.textContent.trim()),
    };
  })()`, true);
  assert.deepStrictEqual(questionUi, {
    describedBy: 'popupBody',
    groupRole: 'group',
    groupLabel: '질문 응답',
    buttons: ['답변 보내기', '거부', '터미널로 이동'],
  });

  // A Claude question's body is its question text (main.js); it is shown once, in its field.
  manager.upsert({ id: 'repeat', type: 'question', provider: 'Claude', title: '확인', body: '배포할까요?', detail: '배포할까요?',
    questions: [{ id: 'go', question: '배포할까요?', allowOther: true, options: [{ id: 'yes', value: 'yes', label: '예' }, { id: 'no', value: 'no', label: '아니요' }] }] }, 'repeat');
  await waitFor(() => [...manager.windows.values()].some(entry => entry.record.request.id === 'repeat' && entry.ready && entry.presented));
  const repeatEntry = [...manager.windows.values()].find(entry => entry.record.request.id === 'repeat');
  const repeated = await repeatEntry.window.webContents.executeJavaScript("document.querySelector('#popupCard').innerText.split('배포할까요?').length - 1", true);
  assert.equal(repeated, 1, 'a question that is also the popup body is shown once');
  manager.remove('repeat', 'repeat');
  console.log('PASS attention popup: a question is shown once');

  await permissionEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.allow').click()", true);
  await waitFor(() => decisions.some(item => item.request.id === 'permission'));
  await questionEntry.window.webContents.executeJavaScript("document.querySelector('input[value=\"Windows\"]').click(); document.querySelector('.popup-form').requestSubmit()", true);
  await waitFor(() => decisions.some(item => item.request.id === 'question'));
  assert.deepStrictEqual(decisions.find(item => item.request.id === 'permission').decision, { action: 'allow' });
  assert.deepStrictEqual(decisions.find(item => item.request.id === 'question').decision, {
    action: 'answer', answers: [{ questionId: 'environment', values: ['Windows'], otherText: '', text: '' }],
  });

  manager.reconcile('e2e', [{
    id: 'paged-questions', type: 'question', title: '여러 질문 확인', canDeny: true,
    questions: [
      { id: 'location', question: '어디에서 실행할까요?', options: [{ id: 'local', value: 'local', label: '내 컴퓨터' }, { id: 'remote', value: 'remote', label: '서버' }] },
      { id: 'checks', question: '어떤 검사를 실행할까요?', multiple: true, allowOther: true, options: ['lint', 'test'] },
      { id: 'note', question: '추가로 필요한 내용을 알려주세요.' },
    ],
  }]);
  const paged = manager.windows.get('e2e\u0000paged-questions');
  await waitFor(() => paged?.ready && paged.presented);
  const pageState = () => paged.window.webContents.executeJavaScript(`({
    visible:[...document.querySelectorAll('.popup-question:not([hidden])')].map(field=>field.dataset.questionId),
    progress:document.querySelector('.question-progress').textContent,
    previousDisabled:document.querySelector('.question-previous').disabled,
    nextHidden:document.querySelector('.question-next').hidden,
    submitHidden:document.querySelector('.question-submit').hidden,
  })`);
  assert.deepStrictEqual(await pageState(), {visible:['location'],progress:'질문 1 / 3',previousDisabled:true,nextHidden:false,submitHidden:true});
  await paged.window.webContents.executeJavaScript("document.querySelector('.question-next').click()", true);
  assert.deepStrictEqual((await pageState()).visible, ['checks']);
  await paged.window.webContents.executeJavaScript(`(() => {
    const field=document.querySelector('fieldset[data-question-id="checks"]');
    field.querySelector('input[value="lint"]').click();field.querySelector('input[value="test"]').click();
    field.querySelector('input[data-other="true"]').click();field.querySelector('.popup-other-text').value='integration';
    document.querySelector('.question-next').click();
    document.querySelector('textarea').value='한글 메모 😀';
    document.querySelector('.popup-form').requestSubmit();
  })()`, true);
  assert.deepStrictEqual((await pageState()).visible, ['location'], 'submit reveals the first required answer, even on a hidden earlier page');
  assert.equal(await paged.window.webContents.executeJavaScript("document.querySelector('.popup-error').textContent"), '필수 답변입니다.');
  assert.equal(decisions.some(item=>item.request.id==='paged-questions'), false, 'incomplete pages never send partial answers');
  await paged.window.webContents.executeJavaScript("document.querySelector('input[value=local]').click();document.querySelector('.question-next').click()", true);
  const preserved = await paged.window.webContents.executeJavaScript(`(() => {const field=document.querySelector('fieldset[data-question-id="checks"]');return {checked:[...field.querySelectorAll('input:checked')].map(input=>input.dataset.other==='true'?'other':input.value),other:field.querySelector('.popup-other-text').value};})()`);
  assert.deepStrictEqual(preserved,{checked:['lint','test','other'],other:'integration'});
  await paged.window.webContents.executeJavaScript("document.querySelector('.question-previous').click()", true);
  assert.equal(await paged.window.webContents.executeJavaScript("document.querySelector('input[value=local]').checked"), true);
  await paged.window.webContents.executeJavaScript("document.querySelector('.question-next').click()", true);
  await paged.window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  fs.writeFileSync(path.join(artifactDirectory,'attention-popup-paged.png'),(await paged.window.webContents.capturePage()).toPNG());
  assert(paged.window.getBounds().height<=600,'multi-question pages remain compact');
  await paged.window.webContents.executeJavaScript("document.querySelector('.question-next').click()", true);
  assert.deepStrictEqual(await pageState(),{visible:['note'],progress:'질문 3 / 3',previousDisabled:false,nextHidden:true,submitHidden:false});
  assert.equal(await paged.window.webContents.executeJavaScript("document.querySelector('textarea').value"),'한글 메모 😀');
  await paged.window.webContents.executeJavaScript("document.querySelector('.popup-form').requestSubmit()",true);
  await waitFor(()=>decisions.some(item=>item.request.id==='paged-questions'));
  assert.deepStrictEqual(decisions.find(item=>item.request.id==='paged-questions').decision,{
    action:'answer',answers:[
      {questionId:'location',values:['local'],otherText:'',text:''},
      {questionId:'checks',values:['lint','test'],otherText:'integration',text:''},
      {questionId:'note',values:[],otherText:'',text:'한글 메모 😀'},
    ],
  });
  console.log('PASS paged questions: one visible page, back/next, retained radio/multi/Other/Unicode text, required-page navigation and one complete response');

  manager.reconcile('e2e', [{
    id: 'permission-suggestion', type: 'permission', title: '권한 요청', detail: 'npm test', toolLabel: 'Bash',
    permissionSuggestions: [{ id: 'always-npm-test', label: '항상 허용 `npm test`' }],
  }]);
  const suggestionEntry = manager.windows.get('e2e\u0000permission-suggestion');
  await waitFor(() => suggestionEntry?.ready && suggestionEntry.presented);
  await suggestionEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.suggestion').click()", true);
  await waitFor(() => decisions.some(item => item.request.id === 'permission-suggestion'));
  assert.deepStrictEqual(decisions.find(item => item.request.id === 'permission-suggestion').decision, {
    action: 'suggestion', suggestionId: 'always-npm-test',
  });

  manager.reconcile('e2e', [{
    id: 'permission-open', type: 'permission', title: '권한 요청', detail: 'npm test', toolLabel: 'Bash',
    openMain: true, openMainLabel: '터미널로 이동',
  }]);
  const openEntry = manager.windows.get('e2e\u0000permission-open');
  await waitFor(() => openEntry?.ready && openEntry.presented);
  await openEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.open-main').click()", true);
  await waitFor(() => openedInMain.includes('permission-open'));
  await waitFor(() => !manager.windows.has('e2e\u0000permission-open'));

  manager.reconcile('e2e', [{
    id: 'question-deny', type: 'question', title: '질문', body: '계속 진행할까요?', canDeny: true,
    questions: [{ id: 'continue', question: '계속 진행할까요?', options: [{ id: 'yes', value: '예', label: '예' }] }],
  }]);
  const denyQuestionEntry = manager.windows.get('e2e\u0000question-deny');
  await waitFor(() => denyQuestionEntry?.ready && denyQuestionEntry.presented);
  await denyQuestionEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.question-deny').click()", true);
  await waitFor(() => decisions.some(item => item.request.id === 'question-deny'));
  assert.deepStrictEqual(decisions.find(item => item.request.id === 'question-deny').decision, { action: 'deny' });

  manager.reconcile('e2e', [{
    id: 'revision-race', type: 'permission', title: '갱신 전 권한', body: 'old revision',
  }]);
  const raceEntry = manager.windows.get('e2e\u0000revision-race');
  await waitFor(() => raceEntry?.ready && raceEntry.presented);
  await raceEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.allow').click()", true);
  await waitFor(() => typeof finishOldRevision === 'function');
  manager.reconcile('e2e', [{
    id: 'revision-race', type: 'permission', title: '갱신 후 권한', body: 'new revision',
  }]);
  await waitFor(() => raceEntry.window.webContents.executeJavaScript(
    "document.querySelector('.popup-command')?.textContent === 'new revision' && !document.querySelector('.popup-button.deny')?.disabled",
    true,
  ));
  finishOldRevision({ ok: true });
  await waitFor(() => !raceEntry.busy);
  assert.strictEqual(manager.windows.get('e2e\u0000revision-race'), raceEntry);
  assert.equal(raceEntry.window.isDestroyed(), false);
  await raceEntry.window.webContents.executeJavaScript("document.querySelector('.popup-button.deny').click()", true);
  await waitFor(() => decisions.filter(item => item.request.id === 'revision-race').length === 2);
  assert.deepStrictEqual(
    decisions.filter(item => item.request.id === 'revision-race').map(item => [item.request.body, item.decision.action]),
    [['old revision', 'allow'], ['new revision', 'deny']],
  );
  await waitFor(() => !manager.windows.has('e2e\u0000revision-race'));

  manager.reconcile('e2e', [{ id: 'toggle', type: 'input', title: '입력 필요', body: 'Whitebox에서 답해 주세요.' }]);
  assert.equal(manager.status().windowCount, 1);
  manager.setEnabled(false);
  assert.equal(manager.status().windowCount, 0);
  manager.setEnabled(true);
  assert.equal(manager.status().windowCount, 1);
  manager.dispose();
  // The motion of the popup, tray popover, pulled-out window and phone page.
  await require('./tests/companion-motion')({ BrowserWindow });
  return { permissionScreenshot, questionScreenshot };
}

run().then(({ permissionScreenshot, questionScreenshot }) => {
  process.stdout.write(`Attention popup integration passed: ${permissionScreenshot}; ${questionScreenshot}\n`);
  app.quit();
}, error => {
  process.stderr.write(`${error.stack}\n`);
  app.exit(1);
}).finally(() => {
  try { fs.rmSync(temporaryUserData, { recursive: true, force: true }); } catch {}
});
