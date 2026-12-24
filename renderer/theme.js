'use strict';

(() => {
  const STORAGE_KEY = 'whitebox:theme:v1';
  const THEMES = new Set(['dark', 'light']);

  function readTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return THEMES.has(saved) ? saved : 'dark';
    } catch (_error) {
      return 'dark';
    }
  }

  const MODE_KEY = 'whitebox:theme-mode:v1';
  const systemAppearance = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem(MODE_KEY); } catch (_) { /* Keep the existing explicit theme. */ }
  if (!['light', 'dark', 'system'].includes(preference)) preference = readTheme();
  let theme = preference === 'system' ? (systemAppearance.matches ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = theme;

  function syncNativeThemeAppearance() {
    try {
      const result = window.whitebox?.setThemeAppearance?.(theme);
      result?.catch?.(() => {});
    } catch (_error) {
      // The page theme must remain usable even if the optional native bridge is unavailable.
    }
  }

  syncNativeThemeAppearance();

  function label(key, fallback) {
    return window.WhiteboxI18n?.t?.(key) || fallback;
  }

  function syncControls() {
    const light = theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(button => {
      const nextLabel = light
        ? label('settings.theme.switch_to_dark', '어두운 색상으로 바꾸기')
        : label('settings.theme.switch_to_light', '밝은 색상으로 바꾸기');
      button.setAttribute('aria-label', nextLabel);
      button.setAttribute('title', nextLabel);
      button.setAttribute('aria-pressed', light ? 'true' : 'false');
      const visibleLabel = button.querySelector('[data-theme-toggle-label]');
      if (visibleLabel) {
        visibleLabel.textContent = light
          ? label('settings.theme.switch_to_dark', '어두운 모드로 전환')
          : label('settings.theme.switch_to_light', '밝은 모드로 전환');
      }
    });
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      const selected = button.dataset.themeChoice === preference;
      button.setAttribute('aria-checked', selected ? 'true' : 'false');
      button.tabIndex = selected ? 0 : -1;
      button.classList.toggle('active', selected);
    });
    const settingsTitle = document.querySelector('#themeSettingsTitle');
    if (settingsTitle) {
      settingsTitle.textContent = light
        ? label('settings.theme.current_light', '현재 화면 모드: 밝은 모드')
        : label('settings.theme.current_dark', '현재 화면 모드: 어두운 모드');
    }
  }

  function setTheme(nextTheme, options = {}) {
    if (!['light', 'dark', 'system'].includes(nextTheme)) return false;
    const resolved = nextTheme === 'system' ? (systemAppearance.matches ? 'dark' : 'light') : nextTheme;
    const changed = theme !== resolved || preference !== nextTheme;
    preference = nextTheme;
    theme = resolved;
    // Every colour changes together: buttons that fade theirs would be unreadable
    // on the new background for a moment (motion.css, data-theme-switching).
    const page = document.documentElement, switching = page.dataset.theme !== theme;
    if (switching) page.dataset.themeSwitching = '';
    page.dataset.theme = theme;
    if (switching) { void page.offsetHeight; delete page.dataset.themeSwitching; }
    syncNativeThemeAppearance();
    if (options.persist !== false) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
        localStorage.setItem(MODE_KEY, preference);
      } catch (error) {
        window.WhiteboxRendererUtils?.reportRecoverableError?.('theme-save', error);
      }
    }
    syncControls();
    if (changed) {
      window.dispatchEvent(new CustomEvent('whitebox:theme-changed', {
        detail: { theme },
      }));
    }
    return changed;
  }

  systemAppearance.addEventListener('change', () => { if (preference === 'system') setTheme('system', { persist: false }); });

  function bindControls() {
    syncControls();
    document.addEventListener('click', event => {
      const toggle = event.target.closest('[data-theme-toggle]');
      if (toggle) {
        setTheme(theme === 'light' ? 'dark' : 'light');
        return;
      }
      const choice = event.target.closest('[data-theme-choice]');
      if (choice) setTheme(choice.dataset.themeChoice);
    });
    document.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      const choice = event.target.closest('[data-theme-choice][role="radio"]');
      const group = choice?.closest('[role="radiogroup"]');
      if (!choice || !group) return;
      const choices = [...group.querySelectorAll('[data-theme-choice][role="radio"]')]
        .filter(button => !button.disabled && !button.hidden);
      if (!choices.length) return;
      const current = Math.max(0, choices.indexOf(choice));
      const nextIndex = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? choices.length - 1
          : (current + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + choices.length) % choices.length;
      const next = choices[nextIndex];
      event.preventDefault();
      setTheme(next.dataset.themeChoice);
      next.focus({ preventScroll: true });
    });
    window.addEventListener('whitebox:locale-changed', syncControls);
  }

  window.WhiteboxTheme = Object.freeze({
    getTheme: () => theme,
    getPreference: () => preference,
    setTheme,
    syncControls,
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindControls, { once: true });
  } else {
    bindControls();
  }
})();
