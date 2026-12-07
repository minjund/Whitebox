'use strict';
// The chat shows everything the terminal shows (2026-12-07): a long message in
// full, every tool's whole input and output and Claude's thinking when a row is
// opened, and rows already on screen stay when newer rows push the live part on.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalConversation, claudeDetail, codexDetail } = require('../../src/terminalConversation');
const createChatRender = require('../../renderer/chat-render');

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = n => new Date(Date.UTC(2026, 11, 7, 0, 0, n)).toISOString();

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-full-'));
  try {
    // Claude: a 20,000-character message, a tool call with a long command and a
    // long output, and thinking with words.
    const claude = path.join(dir, 'claude.jsonl');
    const long = `${'가'.repeat(19990)}끝까지-보여요`;
    const command = `echo ${'x'.repeat(2000)} && echo done`;
    const output = `${'출력 '.repeat(3000)}마지막 줄`;
    const thinking = `${'생각 '.repeat(400)}결론`;
    const rows = [
      { type: 'user', uuid: uuid(1), sessionId: 's', cwd: '/tmp/p', timestamp: at(1), message: { role: 'user', content: long } },
      { type: 'assistant', uuid: uuid(2), sessionId: 's', cwd: '/tmp/p', timestamp: at(2), message: { id: 'm1', role: 'assistant', model: 'claude-test',
        content: [{ type: 'thinking', thinking, signature: 'sig' }, { type: 'text', text: '명령을 돌려 볼게요' }, { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command, description: '긴 명령' } }], usage: { input_tokens: 1, output_tokens: 1 } } },
      // Another record that repeats the call id before the real result row.
      { type: 'api-request-blob', sessionId: 's', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'not this one' }] } },
      { type: 'user', uuid: uuid(3), sessionId: 's', cwd: '/tmp/p', timestamp: at(3), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: output }] }] } },
      { type: 'assistant', uuid: uuid(4), sessionId: 's', cwd: '/tmp/p', timestamp: at(4), message: { id: 'm2', role: 'assistant', model: 'claude-test', stop_reason: 'end_turn', content: [{ type: 'text', text: '끝났어요' }], usage: { input_tokens: 1, output_tokens: 1 } } },
    ];
    fs.writeFileSync(claude, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
    const conversation = new TerminalConversation({});
    const stat = fs.statSync(claude);
    const chat = conversation.parseRange('claude', claude, stat, 0, stat.size);
    const user = chat.find(row => row.role === 'user');
    assert.equal(user.text, long, 'a 20,000-character message comes whole (it was cut at 12,000)');
    const tool = chat.find(row => row.role === 'tool');
    assert.equal(tool.more, true, 'a tool row says more can be read');
    assert(tool.text.length < 1300, 'the row itself carries a preview only');
    const think = chat.find(row => row.role === 'thinking');
    assert(think && think.more && think.text.length <= 600, 'thinking with words is a row, previewed');
    assert.deepEqual(chat.map(row => row.role), ['user', 'thinking', 'assistant', 'tool', 'assistant']);
    const bytes = fs.readFileSync(claude);
    const detail = claudeDetail(bytes, tool.id);
    assert.equal(detail.input, command, 'the whole command');
    assert.equal(detail.output, output, 'the whole output, from the user row (not a repeated record)');
    assert.equal(claudeDetail(bytes, think.id).text, thinking, 'the whole thinking');
    assert.equal(claudeDetail(bytes, `${uuid(9)}:0`), null, 'an unknown row');
    assert.equal(claudeDetail(bytes, 'not-a-row'), null);

    // Codex: a shell call and its output.
    const codex = path.join(dir, 'codex.jsonl');
    fs.writeFileSync(codex, [
      { type: 'response_item', timestamp: at(1), payload: { type: 'function_call', name: 'exec_command', call_id: 'call_7', arguments: JSON.stringify({ cmd: 'ls -la' }) } },
      { type: 'response_item', timestamp: at(2), payload: { type: 'function_call_output', call_id: 'call_7', output: JSON.stringify({ output: 'a.txt\nb.txt', metadata: { exit_code: 0 } }) } },
    ].map(row => JSON.stringify(row)).join('\n') + '\n');
    const codexBytes = fs.readFileSync(codex);
    assert.deepEqual(codexDetail(codexBytes, 'call_7'), { kind: 'tool', input: 'ls -la', output: 'a.txt\nb.txt', failed: false });
    assert.equal(codexDetail(codexBytes, 'call_8'), null);

    // The renderer: an opened tool row reads its detail once, then shows input and output.
    const loads = [];
    let redraws = 0;
    const render = createChatRender({ t: key => key, esc: value => String(value ?? '').replace(/[&<>"']/gu, c => `&#${c.charCodeAt(0)};`),
      loadDetail: async (id, rowId) => { loads.push(rowId); return { available: true, ...detail }; }, onDetail: () => { redraws += 1; } });
    const turn = { user, rows: chat.filter(row => row !== user) };
    render.toggle('c', `group:${think.id}`);
    render.toggle('c', `tool:${tool.id}`);
    const loading = render.turnHtml('c', turn, false, 'Claude');
    assert(loading.includes('전체 내용을 불러오는 중…'), 'loading, the preview stands');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(loads, [tool.id]); assert.equal(redraws, 1);
    const opened = render.turnHtml('c', turn, false, 'Claude');
    assert(opened.includes('마지막 줄') && opened.includes('echo done'), 'the whole input and output once read');
    assert(opened.includes('명령을 돌려 볼게요') && opened.includes('끝났어요'), 'what the AI said on the way stays after the answer');
    render.turnHtml('c', turn, false, 'Claude');
    assert.equal(loads.length, 1, 'read once');

    // Rows already shown stay when the newest 3 move on past them.
    const ids = list => list.map(row => row.id);
    const row = id => ({ id, role: 'assistant', text: id });
    let state = render.history.live(render.history.empty(), { messages: [row('a'), row('b'), row('c')], liveFrom: 'a', older: 'cursor-1' });
    state = render.history.live(state, { messages: [row('b'), row('c'), row('d')], liveFrom: 'b', older: 'cursor-2' });
    assert.deepEqual(ids(render.history.messages(state)), ['a', 'b', 'c', 'd'], 'a stays');
    assert.equal(state.older, 'cursor-1', 'reading back goes on from the first row shown');
    assert.equal(render.history.from(state), 'b', 'from now on the live rows come from the first live row');
    state = render.history.live(state, { from: 'b', messages: [row('b'), row('c'), row('d'), row('e')], liveFrom: 'b' });
    assert.deepEqual(ids(render.history.messages(state)), ['a', 'b', 'c', 'd', 'e']);
    // The same first row with more before it now: reading back goes on from the reply's place.
    let same = render.history.live(render.history.empty(), { messages: [row('a')], liveFrom: 'a', older: null });
    same = render.history.live(same, { messages: [row('a'), row('b')], liveFrom: 'a', older: 'page-1' });
    assert.equal(same.older, 'page-1', 'more history found before the same first row');
    // Another conversation (nothing in common) starts over.
    state = render.history.live(state, { messages: [row('x')], liveFrom: 'x', older: null });
    assert.deepEqual(ids(render.history.messages(state)), ['x']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log('PASS chat full content: long message whole, tool rows previewed with whole input and output on opening (Claude, Codex), thinking, notes kept after the answer, shown rows kept as the live part moves');
})().catch(error => { console.error(error); process.exit(1); });
