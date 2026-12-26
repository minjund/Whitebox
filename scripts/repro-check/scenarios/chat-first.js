'use strict';
// Scenario: with no AI terminal on screen, the chat view cannot be chosen. No AI.
module.exports = {
  name: 'chat-first',
  complaint: '터미널 ui밖에 선택이 안돼 이게 처음 터미널을 안열면 채팅 ui로 안바뀌거든?',
  symptom: '앱을 처음 켠 상태에서 위쪽 "채팅"을 고를 수 없거나, 골라도 메시지를 쓰는 입력창이 나오지 않는다.',
  needsClaude: false,
  timeoutSec: 90,

  async steps(page, ctx) {
    // 1. First run, nothing opened by hand.
    await page.waitFor(() => Boolean(window.WhiteboxWorkspace) && !window.WhiteboxWorkspace.getState().busy, '작업 공간', 40000);
    await ctx.sleep(3000);
    await page.shot('0-first-run');
    const read = () => page.eval(() => {
      const shown = el => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden]'));
      const button = document.querySelector('[data-workspace-mode="chat"]');
      const inputs = [...document.querySelectorAll('#wbCanvas textarea')]
        .filter(el => shown(el) && !el.disabled && !el.closest('.xterm') && el.getBoundingClientRect().width >= 150 && Number(getComputedStyle(el).opacity) > 0);
      return { button: shown(button), disabled: Boolean(button?.disabled), pressed: button?.getAttribute('aria-pressed') || '', composers: inputs.length, title: button?.title || '' };
    });

    // 2. Choose chat.
    const before = await read();
    ctx.log({ ev: 'first-run', before });
    if (!before.button) return { symptom: null, note: '"채팅" 버튼을 못 찾음' };
    if (before.disabled) return { symptom: true, note: `"채팅" 버튼이 꺼져 있음 (${before.title})` };
    await page.click('[data-workspace-mode="chat"]');
    await ctx.sleep(1500);
    const after = await read();
    ctx.log({ ev: 'after-choose', after });
    await page.shot('1-chat-chosen');

    // 3. Verdict (frozen before the run and before the fix was read).
    if (after.pressed === 'true' && after.composers > 0) return { symptom: false, note: `"채팅"이 켜지고 입력창 ${after.composers}개가 보임` };
    return { symptom: true, note: `"채팅"을 눌러도 입력창이 없음 (pressed=${after.pressed}, 입력창 ${after.composers}개)` };
  },
};
