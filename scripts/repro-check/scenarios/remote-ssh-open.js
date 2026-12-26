'use strict';
// Scenario: Settings > Remote, the opened SSH section folds by itself. No AI.
// Written after the cause was known (5 s redraw); judged only by what is on screen.
//   Y: the section was open right after the click and is closed within 13 s, untouched.
//   N: it stays open for 13 s (two or more 5 s polls) and still closes on a click.
//   undecidable: the section was not found or did not open.
module.exports = {
  name: 'remote-ssh-open',
  complaint: '여기에 보면 ssh로 연결하기 저거를 누르면 펼쳐지는데, 5초뒤에 다시 접혀 버그인거 아냐?',
  symptom: '설정 > 원격에서 펼친 "SSH로 연결하기 (고급)"가 아무것도 누르지 않았는데 13초 안에 다시 접힌다.',
  needsClaude: false,
  timeoutSec: 90,

  async steps(page, ctx) {
    await ctx.newShell();
    await page.click('[data-action="settings"]');
    await ctx.sleep(500);
    await page.click('[data-settings-section="remote"]');
    await page.waitFor(() => Boolean(document.querySelector('.wb-remote-ssh summary')), 'ssh section', 15000);
    const isOpen = () => page.eval(() => Boolean(document.querySelector('.wb-remote-ssh')?.open));
    await page.click('.wb-remote-ssh summary');
    await ctx.sleep(200);
    await page.shot('opened');
    if (!await isOpen()) return { symptom: null, note: '눌러도 펼쳐지지 않음' };
    const start = Date.now();
    while (Date.now() - start < 13000) {
      await ctx.sleep(250);
      if (!await isOpen()) {
        await page.shot('folded');
        return { symptom: true, note: `${((Date.now() - start) / 1000).toFixed(1)}초 뒤 저절로 접힘` };
      }
    }
    await page.shot('after-13s');
    await page.click('.wb-remote-ssh summary');
    await ctx.sleep(200);
    if (await isOpen()) return { symptom: null, note: '13초 유지됐지만 다시 눌러도 접히지 않음' };
    return { symptom: false, note: '13초 동안 펼쳐져 있고, 다시 누르면 접힘' };
  },
};
