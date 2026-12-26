'use strict';
// Scenario: light theme, but the terminal stays black. No AI.
// Written after the cause was known (fixed dark theme); judged only by the drawn pixels.
//   Y: with the light theme on, a live terminal's canvas is dark (luminance < 0.5).
//   N: it is light in the light theme, dark again in the dark theme.
//   undecidable: no canvas, or the page itself did not turn light.
module.exports = {
  name: 'light-terminal',
  complaint: '어떻게 라이트 모드일때 터미널은 검은색이야? 이것도 같이 라이트 모드 되어야하는거 아냐?',
  symptom: '라이트 모드인데 터미널 화면이 검은색이다.',
  needsClaude: false,
  timeoutSec: 60,

  async steps(page, ctx) {
    const id = await ctx.newShell();
    await ctx.type(id, "printf '\\033[31mred \\033[32mgreen \\033[33myellow \\033[34mblue \\033[37mwhite \\033[90mgray \\033[0mplain\\n'");
    await ctx.enter(id);
    await ctx.sleep(1000);
    const light = () => page.eval(() => {
      const canvas = document.querySelector('#wbCanvas .wb-pane .ghostty-terminal canvas');
      if (!canvas) return null;
      const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width - 3, canvas.height - 3, 1, 1).data;
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    });
    const set = async theme => {
      await page.eval(value => window.WhiteboxTheme.setTheme(value), theme);
      await ctx.sleep(1000);
      await page.shot(theme);
      return { theme: await page.eval(() => document.documentElement.dataset.theme), light: await light() };
    };
    const inLight = await set('light');
    const inDark = await set('dark');
    const note = `터미널 밝기: 라이트 ${inLight.light?.toFixed(2)}, 다크 ${inDark.light?.toFixed(2)}`;
    if (inLight.light === null || inLight.theme !== 'light') return { symptom: null, note };
    if (inLight.light < 0.5) return { symptom: true, note };
    return { symptom: inDark.light < 0.5 ? false : null, note };
  },
};
