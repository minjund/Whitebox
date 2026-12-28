'use strict';
// Scenario: the X that closes Settings stands off the middle of its hover fill. No AI.
module.exports = {
  name: 'settings-close-center',
  complaint: '첨부된 사진보면 창닫기 x 버튼 커서 올렸을때 x가 오른쪽으로 쏠려있네 이거 개선해줘',
  symptom: '설정 창 오른쪽 위 X 버튼에 커서를 올리면 보이는 배경의 가운데에서 X가 0.5px 넘게 벗어나 있다.',
  needsClaude: false,
  timeoutSec: 120,

  async steps(page, ctx) {
    await ctx.newShell();
    const seen = [];
    for (const [width, height] of [[1122, 825], [400, 700]]) {
      await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
      await page.eval(() => { const dialog = document.querySelector('#wbSettings'); if (!dialog.open) document.querySelector('[data-action="settings"]').click(); });
      await ctx.sleep(900);
      const at = await page.eval(() => {
        const button = document.querySelector('#wbSettingsClose button'), icon = button?.querySelector('svg');
        if (!icon || !document.querySelector('#wbSettings').open) return null;
        const b = button.getBoundingClientRect(), i = icon.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, dx: i.left + i.width / 2 - b.left - b.width / 2, dy: i.top + i.height / 2 - b.top - b.height / 2,
          button: [b.width, b.height], icon: [i.width, i.height], parts: [...button.children].map(node => [node.className, node.getBoundingClientRect().width]), gap: getComputedStyle(button).columnGap, padding: getComputedStyle(button).paddingLeft };
      });
      if (!at) return { symptom: null, note: `${width}: 설정 창이나 X 버튼을 못 찾음` };
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await ctx.sleep(300);
      ctx.log({ ev: 'close', width, at });
      await page.shot(`close-${width}`);
      seen.push({ width, ...at });
    }
    const note = seen.map(item => `${item.width}px 창: 가로 ${item.dx.toFixed(2)}px, 세로 ${item.dy.toFixed(2)}px`).join(' · ');
    return { symptom: seen.some(item => Math.abs(item.dx) > 0.5 || Math.abs(item.dy) > 0.5), note };
  },
};
