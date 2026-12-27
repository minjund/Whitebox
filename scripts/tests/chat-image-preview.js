'use strict';
// A picture attached in the message box opens large (chat-composer.js,
// chat-image-viewer.js). Run on a running chat and on the new-chat screen, with
// real key and mouse input, on an empty message box that it leaves empty.
const assert = require('node:assert/strict');

// A value as code for the page.
const literal = value => JSON.stringify(value).replace(/[<>/\u2028\u2029]/gu, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

module.exports = async function chatImagePreviewChecks({ evaluate, waitFor, win, root }) {
  const all = selector => `document.querySelectorAll(${literal(`${root} ${selector}`)})`;
  const one = selector => `document.querySelector(${literal(`${root} ${selector}`)})`;
  const viewer = 'document.querySelector("dialog.wb-image-viewer")';
  const thumb = one('[data-chat-preview]'), box = one('textarea');
  const key = (keyCode, char) => { win.webContents.focus(); for (const type of ['keyDown', ...(char ? ['char'] : []), 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? char : keyCode }); };
  const click = point => { win.webContents.focus(); for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 }); };
  const middle = node => evaluate(`(() => { const at = ${node}.getBoundingClientRect(); return { x: Math.round(at.left + at.width / 2), y: Math.round(at.top + at.height / 2) }; })()`);
  const opened = () => waitFor(`${viewer}?.open && !${viewer}.querySelector('canvas').hidden`, 'the preview opens with the picture');
  const closed = async how => {
    await waitFor(`!${viewer}.open`, `${how} closes the preview`);
    await waitFor(`document.activeElement === ${thumb}`, `${how}: the focus is back on the thumbnail`);
  };

  // A picture far larger than the window, and a file that is not a picture.
  await evaluate(`(async () => { const canvas = document.createElement('canvas'); canvas.width = 6000; canvas.height = 3000;
    const paint = canvas.getContext('2d'); paint.fillStyle = '#2a7'; paint.fillRect(0, 0, 6000, 3000);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const data = new DataTransfer(); data.items.add(new File([blob], 'wide.png', { type: 'image/png' })); data.items.add(new File(['notes'], 'notes.txt', { type: 'text/plain' }));
    ${box}.value = 'DRAFT_KEPT';
    ${box}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await waitFor(`Boolean(${one('[data-chat-preview] img')}) && ${all('.wb-chat-file')}.length === 2`, 'a picture and a file are attached');
  assert.equal(await evaluate(`${all('[data-chat-preview]')}.length`), 1, 'only the picture opens a preview');
  await evaluate(`new Promise(resolve => setTimeout(resolve, 400))`); // the attachments have arrived

  const at = await middle(thumb);
  click(at);
  await opened();
  const shown = await evaluate(`(() => { const canvas = ${viewer}.querySelector('canvas'), at = canvas.getBoundingClientRect();
    return { width: canvas.width, height: canvas.height, ratio: at.width / at.height, fits: at.left >= 0 && at.top >= 0 && at.right <= innerWidth && at.bottom <= innerHeight, label: canvas.getAttribute('aria-label'), screen: screen.width * devicePixelRatio }; })()`);
  assert(shown.width > 128 && shown.width <= Math.max(shown.screen, 1), `sharp, and no larger than the screen: ${JSON.stringify(shown)}`);
  assert(Math.abs(shown.ratio - 2) < 0.02 && shown.fits, `it fits the window with its proportions: ${JSON.stringify(shown)}`);
  assert.equal(shown.label, 'wide.png');
  key('Escape');
  await closed('Escape');

  key('Return', '\r');
  await opened();
  await waitFor(`document.activeElement === ${viewer}.querySelector('[data-viewer-close]')`, 'the close button has the focus');
  click(await middle(`${viewer}.querySelector('[data-viewer-close]')`));
  await closed('the close button');

  key('Space', ' ');
  await opened();
  click(await middle(`${viewer}.querySelector('canvas')`));
  assert.equal(await evaluate(`${viewer}.open`), true, 'a click on the picture keeps it open');
  click({ x: 5, y: 5 });
  await closed('a click on the backdrop');
  assert.deepEqual(await evaluate(`[${box}.value, ${all('.wb-chat-file')}.length]`), ['DRAFT_KEPT', 2], 'the draft and the attachments are as they were');

  // A picture that cannot be read says so.
  await evaluate(`window.WhiteboxImageViewer.open({ file: new File(['broken'], 'broken.png', { type: 'image/png' }), name: 'broken.png', t: window.WhiteboxWorkspaceI18n.t, back: () => ${thumb} })`);
  assert.match(await evaluate(`${viewer}.querySelector('p').textContent`), /이 이미지를 열 수 없어요|Could not open this image|无法打开这张图片/u);
  assert.equal(await evaluate(`${viewer}.querySelector('canvas').hidden`), true);
  key('Escape');
  await closed('Escape');

  // × only removes.
  await evaluate(`${one('.is-image [data-chat-unattach]')}.click()`);
  assert.deepEqual(await evaluate(`[${viewer}.open, ${all('[data-chat-preview]')}.length, ${all('.wb-chat-file')}.length]`), [false, 0, 1], '× takes the picture out and opens nothing');
  await evaluate(`${one('[data-chat-unattach]')}.click(); ${box}.value = ''`);
  await waitFor(`${all('.wb-chat-file')}.length === 0`, 'the message box is empty again');
};
