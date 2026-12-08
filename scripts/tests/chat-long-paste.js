'use strict';
// A long request in the chat shows in full, the way the person sent it: no
// "[붙여 넣은 글 +N줄]" chip and no 240px preview with "더 보기".
const assert = require('node:assert/strict');
const createChatRender = require('../../renderer/chat-render');

const esc = value => String(value ?? '').replace(/[&<>"']/gu, c => `&#${c.charCodeAt(0)};`);
const render = createChatRender({ t: key => key, esc });
const lines = Array.from({ length: 24 }, (_, i) => `LINE${String(i + 1).padStart(2, '0')} 회의 기록`);
const long = { id: 'u1', role: 'user', text: lines.join('\n'), timestamp: '2026-12-07T00:00:00.000Z' };

const html = render.userHtml('t', long);
for (const line of lines) assert.ok(html.includes(line), `${line} shows without opening anything`);
for (const folded of ['wb-chat-paste', 'data-chat-preview', 'wb-chat-more-toggle', 'is-head', '붙여 넣은 글', '더 보기', 'data-chat-toggle'])
  assert.equal(html.includes(folded), false, `no fold: ${folded}`);
assert.deepEqual(render.copies.get('t'), [long.text], 'copy takes the whole text');

// One very long line is whole too.
const wide = render.userHtml('t', { id: 'u2', role: 'user', text: '가'.repeat(1200) + '끝' });
assert.ok(wide.includes('가'.repeat(1200) + '끝'));
assert.equal(wide.includes('긴 글'), false);

// A message still sending (desktop and phone pending rows) is whole as well.
const pending = render.userTextHtml(long.text);
assert.ok(pending.includes('LINE24'));
assert.equal(pending.includes('wb-chat-paste'), false);
assert.equal(render.userTextHtml('짧은 글'), '<div class="wb-chat-user-text">짧은 글</div>');
assert.equal(render.userTextHtml('<b>x</b>').includes('<b>'), false, 'the text is escaped');
assert.equal(render.userTextHtml('a\nb'), '<div class="wb-chat-user-text">a<br>b</div>');

console.log('PASS chat long paste: a 24-line paste and a 1200-char line show in full, no chip or preview, copy whole');
