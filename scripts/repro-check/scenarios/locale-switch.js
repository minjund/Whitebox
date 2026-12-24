'use strict';
// Scenario: changing the language in Settings reloads the window. No AI.
module.exports = {
  name: 'locale-switch',
  complaint: '설정에서 언어를 선택하면 선택되고 창이 초기화되고 다시 켜지거든? 이거 버그아니야? 바꾸면 바꾸는대로 유지가되어야지 왜이래',
  symptom: '설정 창에서 언어를 고르면 창이 새로 불러와지면서 열려 있던 설정 창이 닫히고 화면이 처음 상태로 돌아간다.',
  needsClaude: false,
  timeoutSec: 120,

  async steps(page, ctx) {
    await ctx.newShell();
    await ctx.sleep(1000);
    // Start in Korean, as the user's app was.
    await page.eval(() => {
      if (window.WhiteboxI18n.getLocale() !== 'ko') { window.WhiteboxI18n.setLocale('ko'); location.reload(); }
    });
    await page.waitFor(() => Boolean(window.WhiteboxWorkspace) && document.documentElement.dataset.locale === 'ko', 'korean workspace', 30000);
    await page.eval(() => { window.__reproMarker = 'kept'; });

    await page.click('[data-action="settings"]');
    await ctx.sleep(800);
    const opened = await page.eval(() => Boolean(document.querySelector('#wbSettings')?.open && document.querySelector('#wbLanguage')));
    if (!opened) return { symptom: null, note: '설정 창이나 언어 선택을 못 찾음' };
    await page.shot('0-settings-ko');

    await page.eval(() => {
      const select = document.querySelector('#wbLanguage');
      select.value = 'en';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await ctx.sleep(3000);
    await page.waitFor(() => Boolean(window.WhiteboxWorkspace), 'workspace after change', 30000);
    await ctx.sleep(1000);
    const state = await page.eval(() => ({
      marker: window.__reproMarker || null,
      settingsOpen: Boolean(document.querySelector('#wbSettings')?.open),
      locale: document.documentElement.dataset.locale,
      title: document.querySelector('#wbSettingsTitle')?.textContent || '',
    }));
    ctx.log({ ev: 'after-change', state });
    await page.shot('1-after-change');

    if (state.locale !== 'en') return { symptom: null, note: `언어가 바뀌지 않음 (${state.locale})` };
    if (state.marker !== 'kept' || !state.settingsOpen) {
      return { symptom: true, note: `새로 불러옴=${state.marker !== 'kept'}, 설정 창 열림=${state.settingsOpen}` };
    }
    if (state.title === 'Settings') return { symptom: false, note: '새로고침 없이 영어로 바뀌고 설정 창 유지' };
    return { symptom: null, note: `제목이 번역되지 않음 (${state.title})` };
  },
};
