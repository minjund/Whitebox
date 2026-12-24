'use strict';
// Scenario: the Interface font drop-down drops below its label or cuts its text. No AI.
module.exports = {
  name: 'settings-font-select',
  complaint: '영어일때랑 한국어 일때랑 interface font 설정의 셀렉트 박스가 내려오는데? 이것도 개선이 필요해보이는데?',
  symptom: '설정 > 일반에서 화면 글꼴 선택 상자가 이름 오른쪽이 아니라 설명 아래 줄로 내려가 있거나, 선택지 글자가 잘려 보인다.',
  needsClaude: false,
  timeoutSec: 120,

  async steps(page, ctx) {
    await ctx.newShell();
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.click('[data-action="settings"]');
    await ctx.sleep(800);
    const results = [];
    for (const locale of ['en', 'ko']) {
      // Language changes this way on both sides (before: it reloads the window).
      await page.eval(value => { window.WhiteboxI18n.setLocale(value); location.reload(); }, locale);
      await ctx.sleep(1500);
      await page.waitFor(() => Boolean(window.WhiteboxWorkspace), 'workspace', 30000);
      await page.click('[data-action="settings"]');
      await ctx.sleep(800);
      const state = await page.eval(() => {
        const select = document.querySelector('#wbUiFont');
        const label = select && select.parentElement.querySelector(':scope > label');
        if (!select || !label || !document.querySelector('#wbSettings').open) return null;
        const s = select.getBoundingClientRect(), l = label.getBoundingClientRect();
        const style = getComputedStyle(select);
        const canvas = document.createElement('canvas').getContext('2d');
        canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 16;
        const cut = [...select.options].filter(option => canvas.measureText(option.textContent).width > room).map(option => option.textContent);
        return { wrapped: s.top >= l.bottom - 1, cut, width: innerWidth };
      });
      ctx.log({ ev: 'layout', locale, state });
      await page.shot(`settings-${locale}`);
      if (!state) return { symptom: null, note: `${locale}: 설정 창이나 화면 글꼴 선택 상자를 못 찾음` };
      results.push({ locale, ...state });
    }
    const bad = results.filter(item => item.wrapped || item.cut.length);
    if (bad.length) return { symptom: true, note: bad.map(item => `${item.locale}: 내려감=${item.wrapped}, 잘림=${item.cut.join('/') || '없음'}`).join(' · ') };
    return { symptom: false, note: results.map(item => `${item.locale}: 오른쪽, 잘림 없음`).join(' · ') };
  },
};
