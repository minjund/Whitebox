'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalConversation, chatRows, cleanUserText } = require('../../src/terminalConversation');
const { parseCodex, parseClaude } = require('../../src/agentMonitor');
const { isNonTaskRequest } = require('../../src/terminalReviewTurns');
const { applyCodexRow } = require('../../src/terminalReviewCompletion');
const createChatRender = require('../../renderer/chat-render.js');

// A synthetic Codex 0.160 rollout written to a temporary file and read the way
// the chat pane reads it.
function codexChat(rows) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-codex-chat-'));
  try {
    const file = path.join(directory, 'rollout.jsonl');
    const meta = { timestamp: '2026-11-30T01:00:00.000Z', type: 'session_meta', payload: { id: '01a1aaeb-0000-7000-8000-0000000000c1', timestamp: '2026-11-30T01:00:00.000Z', cwd: '/tmp/project', originator: 'codex-tui', cli_version: '0.160.1', source: 'cli' } };
    fs.writeFileSync(file, [meta, ...rows].map(row => JSON.stringify(row)).join('\n') + '\n');
    const stat = fs.statSync(file);
    const session = parseCodex({ file, mtimeMs: stat.mtimeMs, size: stat.size }, { fullHistory: true, maxBytes: 8 * 1024 * 1024 });
    return { session, rows: chatRows(session.messages) };
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}
let clock = 0;
const at = () => new Date(Date.parse('2026-11-30T01:00:01.000Z') + 1000 * clock++).toISOString();
const userRow = (...texts) => ({ timestamp: at(), type: 'response_item', payload: { type: 'message', role: 'user', content: texts.map(text => ({ type: 'input_text', text })) } });
const turnStart = id => ({ timestamp: at(), type: 'event_msg', payload: { type: 'task_started', turn_id: id } });
const answerRow = text => ({ timestamp: at(), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }], phase: 'final_answer' } });
const execCell = (callId, input) => ({ timestamp: at(), type: 'response_item', payload: { type: 'custom_tool_call', status: 'completed', call_id: callId, name: 'exec', input } });
const AGENTS = '# AGENTS.md instructions for /tmp/project\n\n<INSTRUCTIONS>\nproject instructions\n</INSTRUCTIONS>';
const ENVIRONMENT = '<environment_context>\n  <cwd>/tmp/project</cwd>\n</environment_context>';
const ABORTED = '<turn_aborted>\nThe user interrupted the previous turn on purpose.\n</turn_aborted>';
const SHELL = '<user_shell_command>\n<command>\nls -la\n</command>\n<result>\nExit code: 0\n</result>\n</user_shell_command>';

const tests = [
  {
    name: 'Claude chat shows only what the person typed: no API request copies, reminders or other sessions\' messages',
    run() {
      // Newer Claude Code logs the raw API request too; its user turn carries a tool result
      // and reminders such as another session's hand-back. Only real rows are the chat.
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-claude-blob-'));
      const file = path.join(directory, 'session.jsonl');
      const at = second => `2026-11-30T05:00:${String(second).padStart(2, '0')}.000Z`;
      const reminder = '<system-reminder id="691598aff0c7fffd">\nAnother Claude session sent a message while you were working:\n<agent-message from="a50bd">\n[Subagent hand-back] report\n</agent-message>\n</system-reminder>';
      fs.writeFileSync(file, [
        { type: 'user', uuid: 'u1', sessionId: 's', timestamp: at(1), origin: { kind: 'human' }, message: { role: 'user', content: '\n\n<pasted_content id="078e">\n새 패널 버튼 고쳐 줘\n</pasted_content>' } },
        { type: 'assistant', uuid: 'a1', sessionId: 's', timestamp: at(2), message: { role: 'assistant', content: [{ type: 'text', text: '고칠게요' }] } },
        { type: 'api-request-blob', sessionId: 's', hash: 'h', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }, { type: 'text', text: reminder }] } },
        { type: 'user', uuid: 'u2', sessionId: 's', timestamp: at(3), message: { role: 'user', content: `${reminder}\n계속` } },
        { type: 'user', uuid: 'u3', sessionId: 's', timestamp: at(4), message: { role: 'user', content: reminder } },
      ].map(row => JSON.stringify(row)).join('\n') + '\n');
      const stat = fs.statSync(file);
      const session = parseClaude({ file, mtimeMs: stat.mtimeMs, size: stat.size }, { fullHistory: true, maxBytes: 1024 * 1024 });
      const rows = chatRows(session.messages);
      assert.deepEqual(rows.filter(row => row.role !== 'tool').map(row => [row.role, row.text]), [['user', '새 패널 버튼 고쳐 줘'], ['assistant', '고칠게요'], ['user', '계속']]);
      assert.equal(cleanUserText(`${reminder}hi`), 'hi', 'a reminder with attributes is not part of what was typed');
      fs.rmSync(directory, { recursive: true, force: true });
    },
  },
  {
    name: 'chat rows keep what the person typed, drop injected context and collapse the repeated last prompt',
    run() {
      assert.equal(cleanUserText('<system-reminder>hook text</system-reminder>고쳐 줘'), '고쳐 줘');
      assert.equal(cleanUserText('<command-message>x</command-message><command-name>/model</command-name><command-args>opus</command-args>'), '/model opus');
      assert.equal(cleanUserText('<local-command-caveat>caveat</local-command-caveat>'), '');
      const rows = chatRows([
        { id: 'u1', role: 'user', text: 'reply grape', timestamp: 't1' },
        { id: 'session:3', role: 'user', text: 'reply grape', timestamp: 't9' },
        { id: 's', role: 'system', text: 'SessionStart hook additional context' },
        { id: 'a1', role: 'assistant', text: 'GRAPE', timestamp: 't2' },
        { id: 't1', role: 'tool', title: 'Bash', text: 'x'.repeat(900), timestamp: 't3' },
        { id: 'u2', role: 'user', text: '<system-reminder>only injected</system-reminder>', timestamp: 't4' },
        { id: 'u3', role: 'user', text: 'reply grape', timestamp: 't5' },
      ]);
      assert.deepEqual(rows.map(row => [row.role, row.text.slice(0, 11)]), [['user', 'reply grape'], ['assistant', 'GRAPE'], ['tool', 'xxxxxxxxxxx'], ['user', 'reply grape']],
        'a repeat right after the request is collapsed; the same words after a reply are a new turn');
      assert.equal(rows[2].text.length, 600, 'tool text is bounded');
      assert.equal(rows[2].title, 'Bash');
      // A stopped turn and a "! command" are not words the person wrote.
      const marks = chatRows([
        { id: 'x1', role: 'user', text: '[Request interrupted by user]' },
        { id: 'x2', role: 'user', text: '<bash-input>echo hi</bash-input>' },
        { id: 'x3', role: 'user', text: '<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>' },
        { id: 'x4', role: 'user', text: '[Request interrupted by user for tool use]' },
      ]);
      assert.deepEqual(marks.map(row => [row.role, row.kind || '', row.text]), [['event', 'stopped', ''], ['user', '', '! echo hi'], ['event', 'output', 'hi'], ['event', 'stopped', '']]);
      // Claude refused a session of another account: not an answer, a note on what the next message does.
      const refused = chatRows([
        { id: 'r1', role: 'user', text: '시험 돌려줘' },
        { id: 'r2', role: 'assistant', text: 'This session belongs to another account, so nothing was sent. Send a message to choose which account to use.' },
      ]);
      assert.deepEqual(refused.map(row => [row.role, row.kind || '']), [['user', ''], ['event', 'account']]);
      const html = createChatRender({ t: value => value, esc: value => String(value) }).rowsHtml('t', refused.slice(1));
      assert.match(html, /is-account/u);
      assert.match(html, /다른 계정의 세션이라 Claude가 보내지 않았어요/u);
      assert.match(html, /다음에 보내는 글은 쓸 계정을 고르는 데만 쓰이고 AI에는 가지 않아요/u);
    },
  },
  {
    name: 'Codex chat hides the AGENTS.md, environment, Esc and !cmd context Codex writes as user rows',
    run() {
      const { session, rows } = codexChat([
        turnStart('turn-1'),
        userRow(AGENTS, ENVIRONMENT),
        userRow('AGENTS.md에 개념별 빈 줄 규칙을 추가해줘'),
        answerRow('추가했어요.'),
        turnStart('turn-2'),
        userRow(ABORTED),
        userRow(`${ENVIRONMENT}\n\n로그인 오류를 고쳐 주세요`),
        answerRow('고쳤어요.'),
        userRow(SHELL),
        // AGENTS.md longer than the parser's size cut loses its closing tag.
        userRow(`# AGENTS.md instructions for /tmp/project\n\n<INSTRUCTIONS>\n${'규칙 '.repeat(5000)}\n</INSTRUCTIONS>`),
      ]);
      assert.deepEqual(rows.filter(row => row.role === 'user').map(row => row.text), ['AGENTS.md에 개념별 빈 줄 규칙을 추가해줘', '로그인 오류를 고쳐 주세요'],
        'only what the person typed is a bubble; a request that mentions AGENTS.md stays and mixed context is stripped');
      assert.equal(session.title, '로그인 오류를 고쳐 주세요', 'the session is not named after injected context');
      assert.equal(isNonTaskRequest(`${AGENTS}\n${ENVIRONMENT}`), true);
      assert.equal(isNonTaskRequest(ABORTED), true);
      assert.equal(isNonTaskRequest(SHELL), true);
      assert.equal(isNonTaskRequest('AGENTS.md에 규칙 추가해줘'), false, 'a real request about AGENTS.md is a task');
      assert.equal(isNonTaskRequest(`${ENVIRONMENT}\n로그인 오류를 고쳐 주세요`), false, 'typed words beside the context are a task');
      // The Summary reader's request for a turn is not the context row either.
      const state = {};
      for (const row of [turnStart('turn-3'), userRow(SHELL)]) applyCodexRow(state, row);
      assert.equal(state.request, '', 'a !cmd record does not become the request');
    },
  },
  {
    name: 'Codex code-mode exec cells are listed as the calls they make and counted by kind',
    run() {
      const patch = '*** Begin Patch\\n*** Update File: /tmp/project/src/auth.js\\n@@\\n-a\\n+b\\n' + '+filler line\\n'.repeat(80) + '*** Add File: /tmp/project/src/session.js\\n+new\\n*** End Patch\\n';
      const { rows } = codexChat([
        turnStart('turn-1'),
        userRow('테스트 고쳐 주세요'),
        execCell('call-run', 'const result = await tools.exec_command({cmd:"sleep 20; echo hi", yield_time_ms: 1000});\ntext(result);'),
        execCell('call-poll', 'text(await tools.write_stdin({session_id: 3, chars: "", yield_time_ms: 5000}));'),
        execCell('call-patch', `text(await tools.apply_patch("${patch}"));`),
        execCell('call-pair', 'const r = await Promise.all([tools.exec_command({"cmd":"git status --short"}), tools.exec_command({cmd:\'npm test -- --grep "tools.exec_command("\'})]);\ntext(r);'),
        execCell('call-mcp', 'await tools.mcp__codex_apps__github_create_pull_request({title:"x"})'),
        execCell('call-none', 'text(ALL_TOOLS.filter(x => /file/.test(x.name)))'),
        answerRow('고쳤어요.'),
      ]);
      const tools = rows.filter(row => row.role === 'tool');
      assert.deepEqual(tools.map(row => row.title), ['exec_command', 'write_stdin', 'apply_patch', 'exec_command', 'exec_command', 'mcp__codex_apps__github_create_pull_request', 'exec'],
        'each inner call is a row; a cell calling no tool stays one row');
      assert.deepEqual(tools.map(row => row.id).slice(3, 5), ['call-pair', 'call-pair:1'], 'calls of one cell keep distinct ids');
      const render = createChatRender({ t: value => value, esc: value => String(value) });
      assert.deepEqual(tools.map(row => render.toolKind(row)), ['shell', 'wait', 'edit', 'shell', 'shell', 'other', 'other']);
      assert.deepEqual(tools.map(row => render.toolDetail(row)).slice(0, 5), ['sleep 20; echo hi', '', '/tmp/project/src/auth.js, /tmp/project/src/session.js', 'git status --short', 'npm test -- --grep "tools.exec_command("'],
        'the command, never the script; a patch names every file even past the row size cut');
      assert.doesNotMatch(tools.slice(0, 5).map(row => row.text).join('\n'), /\btext\(|await tools\./u, 'no script code where a call could be read');
      assert.equal(render.workLabel(tools), '파일 2개 편집 · 명령 3개 실행 · 기타 도구 2개', 'a patch counts as file edits and polling a running command is not counted');
    },
  },
  {
    name: 'a chat pane reads only its own terminal\'s Claude/Codex transcript and reparses it only when it changed',
    async run() {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-conversation-'));
      const file = path.join(directory, 'log.jsonl');
      fs.writeFileSync(file, 'x');
      let parses = 0;
      const live = { id: 'terminal:a', creationId: 'workspace:a', pid: 10, status: 'running' };
      let provider = 'codex';
      const reader = new TerminalConversation({
        manager: () => ({ get: async id => (id === live.id ? live : null) }),
        monitor: { scan: () => ({ available: true, processes: [{ pid: 20, ancestorPids: [10], provider }] }) },
        completion: { observe: async () => ({ available: true, state: 'idle', source: { file } }) },
        parsers: { codex: () => { parses++; return { messages: [{ id: 'u', role: 'user', text: 'hi' }, { id: 'a', role: 'assistant', text: 'hello' }] }; } },
      });
      await assert.rejects(reader.read({ id: '../x', creationId: 'workspace:a' }));
      assert.deepEqual(await reader.read({ id: 'terminal:a', creationId: 'workspace:other' }), { available: false, reason: 'session' }, 'another terminal generation is refused');
      const first = await reader.read({ id: 'terminal:a', creationId: 'workspace:a' });
      assert.equal(first.available, true);
      assert.deepEqual(first.messages.map(row => row.text), ['hi', 'hello']);
      const again = await reader.read({ id: 'terminal:a', creationId: 'workspace:a', revision: first.revision });
      assert.equal(again.unchanged, true, 'an unchanged transcript sends no rows');
      await reader.read({ id: 'terminal:a', creationId: 'workspace:a' });
      assert.equal(parses, 1, 'an unchanged file is not parsed again');
      fs.appendFileSync(file, 'y');
      await reader.read({ id: 'terminal:a', creationId: 'workspace:a', revision: first.revision });
      assert.equal(parses, 2, 'a grown file is parsed again');
      provider = 'gemini';
      assert.equal((await reader.read({ id: 'terminal:a', creationId: 'workspace:a' })).reason, 'provider', 'only Claude and Codex terminals have a chat');
      fs.rmSync(directory, { recursive: true, force: true });
    },
  },
];

module.exports = { registerTerminalConversationTests: context => {
  for (const item of tests) context.test(item.name, item.run);
} };
