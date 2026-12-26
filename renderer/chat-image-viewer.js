'use strict';
// An attached picture, large: opened from its thumbnail in the message box
// (chat-composer.js). The page allows only 'self' and data: images, so the
// picture is drawn on a canvas from the file itself, no larger than the screen.
window.WhiteboxImageViewer = (() => {
  let dialog = null, run = 0, returnTo = null;
  const close = () => dialog.close();
  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'wb-image-viewer motion-pop';
    dialog.innerHTML = '<button type="button" data-viewer-close><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button><canvas role="img"></canvas><p role="status"></p>';
    // A click that lands on the dialog itself is a click on the backdrop.
    dialog.addEventListener('click', event => { if (event.target === dialog || event.target.closest('[data-viewer-close]')) close(); });
    // Escape closes the dialog and nothing behind it (the new-chat screen leaves on Escape).
    dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
    // `close` is reported a frame late: a picture opened meanwhile is left alone.
    dialog.addEventListener('close', () => { if (dialog.open) return; run++; returnTo?.()?.focus(); });
  }
  // `back` gives the element the focus returns to; the message box may have been redrawn meanwhile.
  async function open({ file, name, t, back }) {
    if (!dialog) build();
    if (dialog.open) return;
    if (!dialog.isConnected) document.querySelector('#terminalWorkspace').append(dialog);
    const mine = ++run;
    const canvas = dialog.querySelector('canvas'), note = dialog.querySelector('p'), button = dialog.querySelector('button');
    canvas.width = canvas.height = 0; canvas.hidden = true; note.hidden = true; note.textContent = '';
    canvas.setAttribute('aria-label', name);
    dialog.setAttribute('aria-label', name);
    button.setAttribute('aria-label', t('닫기')); button.title = t('닫기');
    returnTo = back;
    dialog.showModal();
    button.focus();
    try {
      const bitmap = await createImageBitmap(file);
      if (mine === run) {
        const ratio = window.devicePixelRatio || 1;
        const scale = Math.min(1, window.screen.width * ratio / bitmap.width, window.screen.height * ratio / bitmap.height);
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        canvas.hidden = false;
      }
      bitmap.close();
    } catch {
      if (mine === run) { note.textContent = t('이 이미지를 열 수 없어요.'); note.hidden = false; }
    }
  }
  return { open };
})();
