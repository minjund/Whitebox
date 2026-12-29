'use strict';
// Settings › Theme: light or dark, the style, how clear the glass is and the colours. What is
// chosen lives in theme.js and look.js; this page only shows it and passes a choice on.
(() => {
  const t = text => window.WhiteboxWorkspaceI18n?.t(text) || text;
  const solid = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
  let root = null;
  const $ = selector => root.querySelector(selector);

  const markup = () => `
    <div class="wb-setting-row"><div><strong>모드</strong><p>밝은 화면과 어두운 화면</p></div><div id="wbSettingsTheme"></div></div>
    <div class="wb-setting-row"><div><strong>스타일</strong><p>창과 메뉴의 재질</p><p id="wbSettingsLookNote" role="status" hidden>앱을 다시 시작하면 창 뒤의 바탕화면이 비쳐 보입니다.</p></div><div id="wbSettingsLook"></div></div>
    <div class="wb-setting-row wb-theme-clear"><div><label for="wbGlassClear"><strong>투명도</strong></label><p id="wbGlassClearNote"></p></div>
      <div class="wb-theme-clear-control"><input id="wbGlassClear" type="range" min="0" max="100" step="5" aria-describedby="wbGlassClearNote" /><output id="wbGlassClearValue" for="wbGlassClear"></output><button type="button" id="wbGlassClearReset">기본값</button></div></div>
    <div class="wb-theme-colors"><strong id="wbThemeColorsTitle">색 테마</strong><p>앱과 터미널의 색을 함께 바꿉니다. 모드와 스타일은 그대로입니다.</p><div id="wbThemeColors" role="radiogroup" aria-labelledby="wbThemeColorsTitle"></div></div>`;

  // The slider works where the desktop shows; elsewhere it says why not.
  function clearNote() {
    const glass = window.WhiteboxLook.windowGlass();
    if (window.WhiteboxLook.getLook() !== 'glass') return '스타일이 리퀴드 글래스일 때 조절할 수 있습니다.';
    if (solid?.matches && /mac/iu.test(navigator.platform)) return "시스템 설정의 '투명도 줄이기'가 켜져 있습니다.";
    if (glass.through) return '창 뒤의 바탕화면이 비치는 정도';
    if (glass.restart) return '앱을 다시 시작하면 조절할 수 있습니다.';
    return '바탕화면이 비치는 창은 macOS에서만 지원합니다.';
  }

  function choices(host, value, label, options, onChange) {
    window.WhiteboxWorkspaceUI?.choices?.(host, { value, label: t(label), options: options.map(([id, name]) => ({ value: id, label: t(name) })), onChange });
  }

  function cards() {
    const themes = window.WhiteboxColorThemes, chosen = window.WhiteboxLook.getColors(), mode = window.WhiteboxTheme?.getTheme?.() === 'light' ? 'light' : 'dark', host = $('#wbThemeColors');
    if (!themes) return;
    if (!host.childElementCount) for (const id of themes.IDS) {
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'wb-theme-card'; card.dataset.colorTheme = id; card.setAttribute('role', 'radio');
      card.innerHTML = '<span class="wb-theme-swatch" aria-hidden="true"><b>Aa</b><i></i><i></i><i></i><i></i></span><span class="wb-theme-name"></span>';
      host.append(card);
    }
    for (const card of host.children) {
      const id = card.dataset.colorTheme, look = themes.card(id, mode), on = id === chosen, swatch = card.firstElementChild;
      card.setAttribute('aria-checked', String(on)); card.tabIndex = on ? 0 : -1;
      card.lastElementChild.textContent = themes.name(id) || t('기본');
      for (const [name, value] of Object.entries({ bg: look.bg, side: look.side, line: look.line, text: look.text })) swatch.style.setProperty(`--${name}`, value);
      [...swatch.querySelectorAll('i')].forEach((dot, at) => dot.style.setProperty('background', look.dots[at]));
    }
  }

  function render() {
    if (!root) return;
    const look = window.WhiteboxLook, theme = window.WhiteboxTheme;
    choices($('#wbSettingsTheme'), theme?.getPreference?.() || theme?.getTheme() || 'dark', '모드', [['light', '라이트'], ['dark', '다크'], ['system', '시스템']], value => theme.setTheme(value));
    choices($('#wbSettingsLook'), look.getLook(), '스타일', [['classic', '기본'], ['glass', '리퀴드 글래스']], value => look.setLook(value));
    $('#wbSettingsLookNote').hidden = !look.windowGlass().restart;
    const slider = $('#wbGlassClear'), works = look.getLook() === 'glass' && look.windowGlass().through && !solid?.matches;
    slider.value = String(look.getClear()); slider.disabled = !works;
    slider.style.setProperty('--at', `${look.getClear()}%`);
    $('#wbGlassClearValue').textContent = `${look.getClear()}%`;
    $('#wbGlassClearReset').disabled = !works || look.getClear() === look.CLEAR;
    $('#wbGlassClearNote').textContent = t(clearNote());
    root.querySelector('.wb-theme-clear').classList.toggle('is-off', !works);
    cards();
  }

  function pick(card) { window.WhiteboxLook.setColors(card.dataset.colorTheme); card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'nearest' }); saved(card); }
  // Settings says "applied" on a change of a field; the cards are buttons.
  const saved = node => node.dispatchEvent(new Event('change', { bubbles: true }));

  function mount(host) {
    root = host;
    // Drawn once: the translator remembers it for a change of language.
    if (window.WhiteboxWorkspaceI18n) window.WhiteboxWorkspaceI18n.mount(root)([markup()]); else root.innerHTML = markup();
    const slider = $('#wbGlassClear');
    slider.addEventListener('input', () => window.WhiteboxLook.setClear(Number(slider.value), { persist: false }));
    slider.addEventListener('change', () => window.WhiteboxLook.setClear(Number(slider.value)));
    $('#wbGlassClearReset').addEventListener('click', event => { window.WhiteboxLook.setClear(window.WhiteboxLook.CLEAR); slider.focus(); saved(event.target); });
    const colors = $('#wbThemeColors');
    colors.addEventListener('click', event => { const card = event.target.closest('.wb-theme-card'); if (card) pick(card); });
    // The keys of a radio group: an arrow moves and chooses.
    colors.addEventListener('keydown', event => {
      const all = [...colors.children], at = all.indexOf(event.target.closest('.wb-theme-card'));
      const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (at < 0 || next === undefined) return;
      event.preventDefault(); pick(all[(next + all.length) % all.length]);
    });
    for (const type of ['whitebox:theme-chosen', 'whitebox:theme-changed', 'whitebox:look-chosen', 'whitebox:look-window']) window.addEventListener(type, render);
    solid?.addEventListener?.('change', render);
  }

  window.WhiteboxThemeSettings = Object.freeze({ mount, render });
})();
