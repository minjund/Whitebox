'use strict';
// 답 속 정책 링크 (설정 > 실험실): off, nothing; on, an answer that changed code
// and finished after the switch asks once by itself, the reply's words become
// links, the changes the words miss are listed under it, a failed request says
// so once and having nothing to send says nothing (renderer/chat-render.js).
const assert = require('assert');
const createChatRender = require('../../renderer/chat-render.js');

const esc = value => String(value ?? '').replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const tick = () => new Promise(resolve => setImmediate(resolve));

(async () => {
  let links = null, answer = { ok: true, items: [], left: 0, skipped: [] };
  const asked = [];
  const render = createChatRender({ t: text => text, esc, onDetail: () => {},
    loadPolicy: async (id, ask) => { asked.push({ id, ask }); return answer; },
    policyLinks: () => links });
  const turn = (stamp, reply = '결제 전에 0원 이하 주문은 막았어요.') => ({ user: { id: 'q', role: 'user', text: '고쳐 줘' }, rows: [
    { id: 'e1', role: 'tool', title: 'Edit', text: 'src/pay.js', timestamp: stamp },
    { id: 'a1', role: 'assistant', text: reply, timestamp: stamp },
  ] });
  const since = Date.parse('2026-12-31T01:00:00Z');

  // Off: no button, no request.
  let html = render.turnHtml('t1', turn('2026-12-31T02:00:00Z'), false);
  await tick();
  assert.ok(!/wb-chat-policy/u.test(html) && !asked.length, 'off shows and sends nothing');

  // On, but the answer finished before the switch: nothing is sent by itself.
  links = { since };
  render.turnHtml('t1', turn('2026-12-31T00:59:00Z'), false);
  await tick();
  assert.equal(asked.length, 0, 'an older answer is not sent');

  // On, a newer answer: one request, then the quote is a link and the rest is listed.
  answer = { ok: true, left: 1, skipped: [{ file: '.env', why: 'name' }], items: [
    { n: 1, file: 'src/pay.js', rule: '0원 이하 주문은 결제하지 않는다', quote: '0원 이하 주문은 막았어요', after: 'x' },
    { n: 2, file: 'src/pay.js', rule: '나머지 주문은 청구한다', quote: '', after: 'y' },
  ] };
  const fresh = turn('2026-12-31T02:00:00Z');
  html = render.turnHtml('t2', fresh, false);
  assert.ok(!/wb-chat-policy/u.test(html), 'nothing shows while it is asked');
  await tick(); await tick();
  assert.equal(asked.length, 1, 'a newer answer asks by itself');
  assert.deepEqual(asked[0].ask.rowIds, ['e1']);
  render.turnHtml('t2', fresh, false);
  await tick();
  assert.equal(asked.length, 1, 'asked once');
  html = render.turnHtml('t2', fresh, false);
  assert.match(html, /<span class="wb-chat-policy-quote" data-chat-policy-item="a1#1" tabindex="0">0원 이하 주문은 막았어요<\/span>/u);
  assert.match(html, /<span>글에 없는 변경 1개<\/span>/u);
  assert.match(html, /data-chat-policy-item="a1#2">나머지 주문은 청구한다<\/button>/u, 'a rule the words miss is listed and hovers');
  assert.match(html, /보내지 않은 변경 1개/u);
  assert.ok(!/코드로 보기|wb-chat-policy is-ask/u.test(html), 'no button any more');
  assert.equal(render.policyItem('t2', 'a1#2').rule, '나머지 주문은 청구한다', 'the listed rule has its card');

  // Nothing could be sent: silent. A failed request: one line with a retry.
  answer = { ok: false, reason: 'hidden', skipped: [{ file: '/tmp/x.js', why: 'outside' }] };
  const hidden = turn('2026-12-31T03:00:00Z', '고쳤어요.');
  render.turnHtml('t3', hidden, false); await tick(); await tick();
  assert.ok(!/wb-chat-policy/u.test(render.turnHtml('t3', hidden, false)), 'nothing to send says nothing');
  answer = { ok: false, reason: 'timeout' };
  const failed = turn('2026-12-31T04:00:00Z', '고쳤어요!');
  render.turnHtml('t4', failed, false); await tick(); await tick();
  html = render.turnHtml('t4', failed, false);
  assert.match(html, /규칙 링크를 만들지 못했어요<\/span><button type="button" class="wb-chat-policy-ask" data-chat-policy="a1">다시<\/button>/u);

  // Turned off again: the links go away with the switch.
  links = null;
  assert.ok(!/wb-chat-policy/u.test(render.turnHtml('t2', fresh, false)), 'off hides the links');
  console.log('chat policy links: OK');
})().catch(error => { console.error(error); process.exit(1); });
