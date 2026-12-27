'use strict';
// Scenario: with Settings open, the window has nothing to be moved by. No AI.
// A real drag needs the OS pointer, which this tool never uses. The drag regions the page
// gives the OS are added up instead, the way Chromium does it (scripts/tests/window-drag.js).
const windowDrag = require('../../tests/window-drag');
module.exports = {
  name: 'settings-window-drag',
  complaint: '설정창을 열면 창이 이동을 못하네 이동가능하게 개선해줘',
  symptom: '설정 창이 열려 있을 때 설정 머리글의 빈 곳이나 앱 창 맨 위쪽 띠가 창을 끄는 영역이 아니다.',
  needsClaude: false,
  timeoutSec: 120,

  async steps(page, ctx) {
    await ctx.newShell();
    await page.cdp('Runtime.evaluate', { expression: windowDrag });
    const seen = [];
    for (const [width, height] of [[1122, 825], [700, 520], [400, 700]]) {
      await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await page.eval(() => { const dialog = document.querySelector('#wbSettings'); if (!dialog.open) document.querySelector('[data-action="settings"]').click(); });
      await ctx.sleep(900);
      const at = await page.eval(() => {
        const box = selector => document.querySelector(selector)?.getBoundingClientRect(), middle = r => window.__dragAt(r.left + r.width / 2, r.top + r.height / 2);
        const header = box('#wbSettings .wb-settings-header'), title = box('#wbSettingsTitle'), close = box('#wbSettingsClose button');
        if (!header || !close || !document.querySelector('#wbSettings').open) return null;
        return { strip: window.__dragAt(innerWidth / 2, 4), header: window.__dragAt((title.right + close.left) / 2, header.top + header.height / 2), title: middle(title), close: middle(close),
          inside: [...document.querySelectorAll('#wbSettings :is(button,input,select,summary,.wb-settings-content)')].filter(node => node.getClientRects().length && middle(node.getBoundingClientRect())).length, stripHeight: box('.window-drag').height, top: header.top };
      });
      ctx.log({ ev: 'drag', width, at });
      await page.shot(`drag-${width}`);
      if (!at) return { symptom: null, note: `${width}: 설정 창을 못 찾음` };
      if (!at.stripHeight) return { symptom: null, note: `${width}: 이 화면에는 창 띠가 없음` };
      if (at.close || at.inside) return { symptom: null, note: `${width}: 누르는 곳이 끌기 영역에 들어감` };
      seen.push({ width, ...at });
    }
    return { symptom: seen.some(item => !item.strip || !item.header), note: seen.map(item => `${item.width}px 창: 위쪽 띠 ${item.strip ? '끌림' : '안 끌림'}, 머리글 ${item.header ? '끌림' : '안 끌림'}`).join(' · ') };
  },
};
