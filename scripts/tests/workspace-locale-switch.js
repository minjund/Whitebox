'use strict';
// Changing the language in Settings translates the window in place. The page is
// not reloaded: Settings stays open on the same page, the terminals keep their
// processes and panes, and no Korean app text is left behind in English or
// Chinese. Interpolated user text (a terminal's name) is never translated.
const assert = require('node:assert/strict');

module.exports = async function localeSwitchChecks({ evaluate, waitFor, manager, win, fixture }) {
  const pids = () => manager.list().map(item => item.pid).sort();
  // Start from a window drawn in Korean, as a Korean user's app is.
  await evaluate('WhiteboxI18n.setLocale("ko")');
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace) && document.querySelector("#wbCanvas .wb-pane")', 'Korean workspace with a terminal pane');
  assert.equal(await evaluate('document.querySelector("#wbSettingsTitle").textContent'), '설정', 'the window starts in Korean');
  // A page marker and a pane node that a reload would both discard.
  await evaluate('window.__localeSwitchMarker = "kept"; window.__localePane = document.querySelector("#wbCanvas .wb-pane")');
  const titleBefore = await evaluate('document.title');
  const before = pids();
  await evaluate('document.querySelector("[data-action=settings]").click()');
  await waitFor('document.querySelector("#wbSettings").open', 'settings open');

  // App chrome only: terminal output, the chat log, inputs and user-named labels are user content.
  const leftoverKorean = `(() => {
    const skip = '.xterm, .wb-terminal-mount, .wb-chat-log, textarea, input, .wb-pane-title, .wb-pane-project, .wb-instance-name, #wbBreadcrumbProject, #wbBreadcrumbPanel, .wb-project-name, [data-group-name], .wb-group-row strong, #wbUpdateVersions, #wbFontPreview, #wbLanguage option';
    const found = [];
    const walker = document.createTreeWalker(document.querySelector('#terminalWorkspace'), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (!element || element.closest(skip)) continue;
      // Closed dialogs and other settings pages count too: they were drawn once and must follow the language.
      if (node.nodeType === Node.TEXT_NODE) { if (/[가-힣]/u.test(node.data)) found.push(node.data.trim()); }
      else for (const name of ['aria-label', 'title', 'placeholder']) {
        const value = node.getAttribute(name);
        if (value && /[가-힣]/u.test(value)) found.push(name + '=' + value);
      }
    }
    return found;
  })()`;

  // Every setting with a drop-down keeps it beside its label (above the narrow-window
  // breakpoint) and wide enough for each choice's text, in every language.
  const selectLayout = `(() => {
    const problems = [];
    const canvas = document.createElement('canvas').getContext('2d');
    for (const page of ['general', 'terminal']) {
      for (const row of document.querySelectorAll('#wbSettings [data-settings-page=' + page + '] .wb-setting-row')) {
        const select = row.querySelector(':scope > select');
        const label = row.querySelector(':scope > label');
        if (!select || !label) continue;
        const shown = !row.closest('[hidden]');
        if (!shown) continue;
        const s = select.getBoundingClientRect(), l = label.getBoundingClientRect();
        if (s.top >= l.bottom - 1) problems.push(select.id + ' wrapped below its label');
        const style = getComputedStyle(select);
        canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 16;
        for (const option of select.options) {
          const need = Math.ceil(canvas.measureText(option.textContent).width);
          if (need > room) problems.push(select.id + ' cuts "' + option.textContent + '" (' + need + ' > ' + Math.floor(room) + ')');
        }
      }
    }
    return problems;
  })()`;
  const checkSelects = async locale => {
    for (const width of [1450, 900, 700]) {
      win.setContentSize(width, 900);
      await waitFor(`innerWidth === ${width}`, `viewport ${width}`);
      for (const page of ['general', 'terminal']) {
        await evaluate(`document.querySelector('[data-settings-section=${page}]').click()`);
        assert.deepEqual(await evaluate(selectLayout), [], `${locale} at ${width}px, ${page} page: drop-downs stay beside their labels and fit their text`);
        if (process.env.WHITEBOX_LOCALE_SHOTS && page === 'general') {
          const image = await win.webContents.capturePage();
          require('node:fs').writeFileSync(require('node:path').join(process.env.WHITEBOX_LOCALE_SHOTS, `${locale}-${width}.png`), image.toPNG());
        }
      }
    }
    await evaluate(`document.querySelector('[data-settings-section=general]').click()`);
    win.setContentSize(1450, 900);
    await waitFor('innerWidth === 1450', 'viewport restored');
  };
  for (const [locale, settings, done] of [['en', 'Settings', 'Done'], ['zh-CN', '设置', '完成'], ['ko', '설정', '완료']]) {
    await evaluate(`document.querySelector('#wbLanguage').value=${JSON.stringify(locale)}; document.querySelector('#wbLanguage').dispatchEvent(new Event('change', { bubbles: true }))`);
    await waitFor(`document.documentElement.dataset.locale === ${JSON.stringify(locale)} && document.querySelector('#wbSettingsTitle').textContent === ${JSON.stringify(settings)}`, `${locale} settings title`);
    assert.equal(await evaluate('window.__localeSwitchMarker'), 'kept', `${locale}: the page was not reloaded`);
    assert.equal(await evaluate('document.querySelector("#wbSettings").open'), true, `${locale}: settings stays open`);
    assert.equal(await evaluate('document.querySelector("[data-settings-page=general]").hidden'), false, `${locale}: settings stays on the same page`);
    assert.equal(await evaluate('document.querySelector("#wbLanguage").value'), locale, `${locale}: the chosen language stays selected`);
    assert.equal(await evaluate('document.querySelector("#wbSettingsDone").textContent'), done, `${locale}: React buttons follow the language`);
    assert.equal(await evaluate('document.title'), titleBefore, `${locale}: the window title keeps the version`);
    assert.equal(await evaluate('window.__localePane.isConnected'), true, `${locale}: the terminal pane was kept, not rebuilt`);
    assert.deepEqual(pids(), before, `${locale}: terminal processes are untouched`);
    if (locale !== 'ko') assert.deepEqual(await evaluate(leftoverKorean), [], `${locale}: no Korean app text left on screen`);
    await checkSelects(locale);
  }
  // The chosen language survives a later reload.
  await evaluate(`document.querySelector('#wbLanguage').value='en'; document.querySelector('#wbLanguage').dispatchEvent(new Event('change', { bubbles: true }))`);
  await waitFor('document.documentElement.dataset.locale === "en"', 'english again');
  assert.equal(await evaluate('localStorage.getItem("whitebox:locale:v1")'), 'en', 'the language is saved');
  await evaluate('WhiteboxI18n.setLocale("ko")');
  await require('./chat-locale-switch')({ evaluate, waitFor, win, fixture });
  console.log('PASS language switch translates in place: no reload, settings stays open, terminals untouched, no Korean chrome left in en/zh-CN');
};
