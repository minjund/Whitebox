'use strict';
// A long request in the chat shows short, the way the terminal shows a paste
// ("[Pasted text #1 +N lines]"): its first two lines and a chip that opens the
// whole text. Nothing is cut: the opened bubble and the copy button carry it all.
const assert = require('node:assert/strict');
const createChatRender = require('../../renderer/chat-render');

const esc = value => String(value ?? '').replace(/[&<>"']/gu, c => `&#${c.charCodeAt(0)};`);
const render = createChatRender({ t: key => key, esc });
const lines = Array.from({ length: 24 }, (_, i) => `LINE${String(i + 1).padStart(2, '0')} 회의 기록`);
const long = { id: 'u1', role: 'user', text: lines.join('\n'), timestamp: '2026-12-07T00:00:00.000Z' };

// Closed: two lines and the chip, the rest is not drawn.
const closed = render.userHtml('t', long);
assert.match(closed, /LINE01/u);
assert.match(closed, /LINE02/u);
assert.equal(closed.includes('LINE03'), false, 'only the first two lines show before it is opened');
assert.match(closed, /class="wb-chat-paste" data-chat-toggle="user:u1" aria-expanded="false"[^>]*>\[붙여 넣은 글 \+22줄\]<\/button>/u, 'a chip like the terminal says how many lines are folded');
assert.equal(closed.includes('data-chat-preview'), false, 'a long request does not use the 240px fade preview');
assert.deepEqual(render.copies.get('t'), [long.text], 'copy still takes the whole text');

// Opened: the whole text and a "접기" chip.
render.toggle('t', 'user:u1');
const opened = render.userHtml('t', long);
assert.match(opened, /LINE24/u, 'the opened bubble has every line');
assert.match(opened, /aria-expanded="true"[^>]*>접기</u);

// One very long line folds by its length.
const wide = render.userHtml('t', { id: 'u2', role: 'user', text: '가'.repeat(1200) });
assert.match(wide, /\[긴 글 1200자\]/u);

// Short requests are unchanged (the old preview with "더 보기").
const short = render.userHtml('t', { id: 'u3', role: 'user', text: '한 줄\n두 줄\n세 줄' });
assert.match(short, /data-chat-preview="user:u3"/u);
assert.equal(short.includes('wb-chat-paste'), false);

// A message still sending: the same short form with the chip as a plain label.
const pending = render.userTextHtml(long.text);
assert.match(pending, /<span class="wb-chat-paste">\[붙여 넣은 글 \+22줄\]<\/span>/u);
assert.equal(pending.includes('LINE03'), false);
assert.equal(render.userTextHtml('짧은 글'), '<div class="wb-chat-user-text">짧은 글</div>');
assert.equal(render.userTextHtml('<b>x</b>').includes('<b>'), false, 'the text is escaped');

console.log('PASS chat long paste: closed shows 2 lines + [붙여 넣은 글 +22줄], opened shows all, pending label, short unchanged');
