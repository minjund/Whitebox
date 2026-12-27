'use strict';
// The chat's message box, shared by the chat panes (terminal-chat.js) and the
// new-chat start screen (chat-start.js): a text box that grows with its text,
// Enter to send (never while a Korean syllable is being composed), and files
// picked, pasted or dropped above the text.
window.WhiteboxChatComposer = function createChatComposer({ api, t, esc }) {
  const MAX_FILES = 10, MAX_FILE_BYTES = 20 * 1024 * 1024;
  const ICONS = {
    plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  };
  // `menu` sits above the box, `tools` after the attach button, `actions` before the send button.
  // The words are the Korean source: the screen draws this with WhiteboxWorkspaceI18n.mount,
  // which translates it and follows a language change.
  const html = ({ menu = '', tools = '', actions = '', placeholder = 'AI에게 보낼 메시지' } = {}) => `<form class="wb-chat-composer is-rich">${menu}<div class="wb-chat-files" hidden></div><textarea rows="1" aria-label="AI에게 보낼 메시지" placeholder="${esc(placeholder)}"></textarea><div class="wb-chat-bar"><button type="button" class="wb-chat-tool" data-chat-attach title="파일·이미지 첨부 · 이미지는 끌어 놓거나 붙여 넣어도 돼요" aria-label="파일·이미지 첨부">${ICONS.plus}</button>${tools}<span class="wb-chat-spacer"></span>${actions}<button type="submit" class="wb-chat-send" title="보내기 (Enter)">${ICONS.up}<span class="wb-chat-sr">보내기</span></button></div><input type="file" multiple hidden data-chat-file-input></form><div class="wb-chat-drop motion-fade" hidden>여기에 놓으면 첨부돼요</div>`;

  // The page allows only data: images, so the preview is a small data: copy
  // (128px), which also keeps a large screenshot out of memory.
  async function thumbnail(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/png');
  }
  const fileSize = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  // `node` holds html(); `keydown` returns true for a key it handled itself.
  // `report` gets a function that says the problem, so a line that stays can follow the language.
  function attach({ node, submit, report, keydown = () => false }) {
    let list = [];
    const form = node.querySelector('form'), input = form.querySelector('textarea');
    const box = form.querySelector('.wb-chat-files'), drop = node.querySelector('.wb-chat-drop'), picker = form.querySelector('[data-chat-file-input]');
    // The text box grows with its text up to 10 lines, then scrolls.
    const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 220)}px`; };
    function drawRows(html) {
      const write = () => { box.innerHTML = html; }, M = window.WhiteboxMotion;
      if (!M) { write(); return; }
      M.update(box, { items: '.wb-chat-file', key: item => item.querySelector('[data-chat-unattach]').dataset.chatUnattach, from: 'none', leave: true }, write);
    }
    function draw() {
      if (list.length) box.hidden = false;
      const pictures = list.filter(item => item.url && !item.seen);
      drawRows(list.map(item => item.image
        ? `<div class="wb-chat-file is-image" title="${esc(item.name)}"><button type="button" class="wb-chat-open" data-chat-preview="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('크게 보기'))}">${item.url ? `<img src="${esc(item.url)}" alt="${esc(item.name)}">` : ''}</button><button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`
        : `<div class="wb-chat-file" title="${esc(item.name)}"><i>${esc((item.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</i><span><b>${esc(item.name)}</b><small>${esc(fileSize(item.size))}</small></span><button type="button" data-chat-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`).join(''));
      box.hidden = !list.length;
      // A preview made a moment after its file takes the empty place.
      for (const item of pictures) { item.seen = true; window.WhiteboxMotion?.enter(box.querySelector(`[data-chat-unattach="${item.key}"]`)?.parentElement.querySelector('img'), { from: 'none' }); }
    }
    drawRows(''); // so that the first file is an arrival
    function add(files) {
      for (const file of files) {
        if (list.length >= MAX_FILES) { report(() => t('파일은 한 번에 10개까지 첨부할 수 있어요.')); break; }
        if (file.size > MAX_FILE_BYTES) { report(() => `${file.name}: ${t('20MB보다 큰 파일은 첨부할 수 없어요.')}`); continue; }
        const item = { key: crypto.randomUUID(), file, name: file.name || 'image.png', size: file.size, image: /^image\//u.test(file.type), url: '' };
        list.push(item);
        if (item.image) thumbnail(file).then(url => { item.url = url; draw(); }).catch(() => { item.image = false; draw(); });
      }
      draw();
    }
    // Each file is written next to the app's data and its path goes into the message:
    // Claude and Codex open a path given in a request (an image as an image).
    async function savedPaths() {
      const paths = [];
      for (const item of list) {
        const saved = await api.saveChatAttachment({ name: item.name, type: item.file.type || '', data: new Uint8Array(await item.file.arrayBuffer()) });
        paths.push(saved.path);
      }
      return paths;
    }
    input.addEventListener('keydown', event => {
      if (keydown(event)) return;
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); submit({ interrupt: event.metaKey || event.ctrlKey }); }
    });
    form.addEventListener('submit', event => { event.preventDefault(); submit({}); });
    input.addEventListener('input', fit);
    picker.addEventListener('change', () => { add([...picker.files]); picker.value = ''; });
    input.addEventListener('paste', event => {
      const files = [...(event.clipboardData?.files || [])];
      if (!files.length) return;
      event.preventDefault();
      add(files);
    });
    const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
    node.addEventListener('dragover', event => { if (!carriesFiles(event)) return; event.preventDefault(); drop.hidden = false; });
    node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) drop.hidden = true; });
    node.addEventListener('drop', event => {
      if (!carriesFiles(event)) return;
      event.preventDefault(); drop.hidden = true;
      add([...event.dataTransfer.files]);
      input.focus();
    });
    form.addEventListener('click', event => {
      if (event.target.closest('[data-chat-attach]')) { picker.click(); return; }
      const remove = event.target.closest('[data-chat-unattach]');
      if (remove) { list = list.filter(item => item.key !== remove.dataset.chatUnattach); draw(); input.focus(); return; }
      const open = event.target.closest('[data-chat-preview]');
      const picture = open && list.find(item => item.key === open.dataset.chatPreview);
      if (picture) window.WhiteboxImageViewer?.open({ file: picture.file, name: picture.name, t, back: () => box.querySelector(`[data-chat-preview="${picture.key}"]`) });
    });
    return {
      input, form, add, savedPaths,
      files: () => list,
      // Files taken back after a failed start keep their previews.
      restoreFiles(items) { list = [...items, ...list].slice(0, MAX_FILES); draw(); },
      clearFiles() { list = []; draw(); },
      // The language changed: only the words are replaced, so the focus stays where it is.
      relabel() {
        for (const remove of box.querySelectorAll('[data-chat-unattach]')) {
          const item = list.find(entry => entry.key === remove.dataset.chatUnattach);
          if (item) remove.setAttribute('aria-label', `${item.name} ${t('첨부 빼기')}`);
        }
        for (const open of box.querySelectorAll('[data-chat-preview]')) {
          const item = list.find(entry => entry.key === open.dataset.chatPreview);
          if (item) open.setAttribute('aria-label', `${item.name} ${t('크게 보기')}`);
        }
      },
      // The typed text without control characters, as it is sent.
      text: () => input.value.replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/gu, '').trim(),
      clearText() { input.value = ''; input.style.height = ''; },
      // Text that comes back goes first; anything already typed stays below it.
      restoreText(text) {
        input.value = input.value.trim() ? `${text}\n\n${input.value}` : text;
        input.setSelectionRange(input.value.length, input.value.length);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      },
    };
  }
  return { html, attach };
};
