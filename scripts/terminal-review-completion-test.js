'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { TerminalReviewCompletion } = require('../src/terminalReviewCompletion');
const { TerminalReview } = require('../src/terminalReview');

module.exports = async function completionChecks() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'whitebox-completion-'));
  try {
    const start = Date.parse('2026-10-21T02:00:00Z');
    const stamp = offset => new Date(start + offset).toISOString();
    const sessionId = 'afac24ae-2ef0-4f7f-8c8f-17c4c4274fdb';
    const claudeHome = path.join(root, 'claude'), codexHome = path.join(root, 'codex');
    const metaFile = path.join(claudeHome, 'sessions/101.json');
    const log = path.join(claudeHome, 'projects/-project', `${sessionId}.jsonl`);
    await fs.mkdir(path.dirname(metaFile), { recursive: true });
    await fs.mkdir(path.dirname(log), { recursive: true });
    const metadata = { pid: 101, kind: 'interactive', sessionId, cwd: '/project', startedAt: start, status: 'idle' };
    const setMeta = overrides => fs.writeFile(metaFile, JSON.stringify({ ...metadata, ...overrides }));
    const user = (id, at, text = 'ㅎㅇ') => ({ type: 'user', sessionId, uuid: id, timestamp: stamp(at), message: { role: 'user', content: [{ type: 'text', text }] } });
    const answer = (at, reason = 'end_turn') => ({ type: 'assistant', uuid: `answer-${at}`, sessionId, timestamp: stamp(at), message: { role: 'assistant', stop_reason: reason, content: [{ type: 'thinking', thinking: 'PRIVATE' }, { type: 'text', text: reason === 'end_turn' ? '완료했습니다. 수집한 문서의 설명을 요약해 전달합니다.' : '완료했습니다.' }] } });
    const append = rows => fs.appendFile(log, rows.map(row => JSON.stringify(row) + '\n').join(''));
    const child = { provider: 'claude', pid: 101, ancestorPids: [100], startedAt: stamp(0) };
    const reader = new TerminalReviewCompletion({ claudeHome, codexHome });
    await setMeta({});
    await append([user('old', 1000), answer(2000)]);
    let result = await reader.observe(child);
    assert.equal(result.state, 'completed');
    assert.match(result.evidence, /ㅎㅇ/u);
    assert.doesNotMatch(result.evidence, /PRIVATE/u, 'hidden reasoning is not review evidence');
    await setMeta({ status: 'working' });
    assert.equal((await reader.observe(child)).state, 'working', 'old end_turn cannot override busy process');
    await setMeta({ pid: 102 });
    assert.equal((await reader.observe(child)).available, false, 'wrong process metadata is rejected');
    await setMeta({ startedAt: start - 60000 });
    assert.equal((await reader.observe(child)).available, false, 'reused PID metadata is rejected');
    await setMeta({});

    let now = start + 3000, calls = 0;
    const service = new TerminalReview({ completion: reader, now: () => now,
      manager: () => ({ get: () => ({ id: 'terminal', creationId: 'epoch', pid: 100, status: 'running' }) }),
      monitor: { scan: () => ({ available: true, processes: [child] }) },
      runner: { generateTerminalReview: async ({ prompt }) => { calls++; assert.match(prompt, /완료했습니다/u); return JSON.stringify({ tasks: [{ requestQuote: 'ㅎㅇ', evidenceQuote: '완료했습니다', actual: '완료했다고 보고', alignment: 'aligned' }] }); } } });
    const capture = (submission, force = false) => service.capture({ id: 'terminal', creationId: 'epoch', text: '❯ ㅎㅇ\n⏺ 완료했습니다.\n❯ ', submission, force });
    await capture();
    assert.equal(calls, 0, 'opening old completed conversation never starts analysis');
    const submission = { id: 'new', request: 'ㅎ', at: now }; // PTY echo may still lack the last IME character.
    assert.equal((await capture(submission)).state, 'awaiting-answer');
    now += 10000;
    await capture(submission, true);
    assert.equal(calls, 0, 'previous answer cannot complete the newly submitted request');
    await append([user('new', 3100),
      { ...answer(3200, 'tool_use'), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'fetch-new', name: 'WebFetch', input: { url: 'https://arxiv.org/html/2610.28380v1' } }] } },
      { ...user('tool-response', 3300), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'fetch-new', content: 'Received 395.7KB (200 OK)', is_error: false }] } },
      answer(4000, 'tool_use')]);
    await capture(submission);
    now += 1000; await capture(submission);
    assert.equal(calls, 0, 'tool or permission pause does not mean completed');
    await append([{ ...answer(5000), sessionId: 'another-session' }]);
    assert.notEqual((await reader.observe(child)).state, 'completed', 'other session records cannot finish this turn');
    const final = Buffer.from(JSON.stringify(answer(6000)) + '\n');
    const split = final.indexOf(Buffer.from('완')) + 1;
    await fs.appendFile(log, final.subarray(0, split));
    await capture(submission);
    assert.equal(calls, 0, 'incomplete JSON and UTF-8 are buffered');
    await fs.appendFile(log, final.subarray(split));
    await capture(submission);
    now += 1000; await capture(submission);
    for (let attempt = 0; calls < 1 && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(calls, 1, 'native end_turn completes exactly once even without a screen completion footer');
    now += 90000; await capture(submission);
    assert.equal(calls, 1, 'idle polling does not repeat completed analysis');
    assert.match((await reader.observe(child)).evidence, /완료했습니다/u, 'split UTF-8 preserved');
    assert.equal((await reader.observe(child)).tools.items[0].status, 'returned');
    assert.match((await reader.observe(child)).tools.items[0].excerpt, /200 OK/u, 'native projection retains tool evidence');
    await append([{ type: 'user', sessionId, uuid: 'tool', timestamp: stamp(7000), message: { role: 'user', content: [{ type: 'tool_result', content: 'result' }] } }]);
    assert.equal((await reader.observe(child)).requestId, 'new', 'tool result is not a submitted chat request');
    await setMeta({ status: 'waiting', waitingFor: 'dialog open', statusUpdatedAt: start + 8000 });
    assert.equal((await reader.observe(child)).state, 'working', 'a dialog before the turn end is still in the turn');
    await setMeta({ status: 'shell', statusUpdatedAt: start + 8000 });
    assert.equal((await reader.observe(child)).state, 'working', 'a shell plus end_turn alone cannot prove the turn ended');
    const turnEnd = { type: 'system', subtype: 'turn_duration', sessionId, uuid: 'duration', parentUuid: 'hook-summary', timestamp: stamp(8000) };
    await append([{ ...turnEnd, parentUuid: 'unrelated-answer' }, { ...turnEnd, isSidechain: true }]);
    assert.equal((await reader.observe(child)).state, 'working', 'unrelated or sidechain completion cannot release the wait');
    await append([{ type: 'system', subtype: 'stop_hook_summary', sessionId, uuid: 'hook-summary', parentUuid: 'answer-6000', timestamp: stamp(7900) }, turnEnd]);
    assert.equal((await reader.observe(child)).state, 'completed', 'linked completed turn is ready even while the background server stays alive');
    // Claude 2.1.346 stays "busy" while a helper AI it launched in the background runs.
    await setMeta({ status: 'busy', statusUpdatedAt: start + 7000 });
    assert.equal((await reader.observe(child)).state, 'working', 'busy with no helper AI left running is still work');
    await append([{ ...turnEnd, uuid: 'duration-agents', timestamp: stamp(8000), pendingBackgroundAgentCount: 1 }]);
    assert.equal((await reader.observe(child)).state, 'completed', 'a turn that ended with helper AIs left running is over while Claude stays busy');
    // Its own /model or /effort menu is open after the turn: "waiting", not work.
    await setMeta({ status: 'waiting', waitingFor: 'dialog open', statusUpdatedAt: start + 8000 });
    assert.equal((await reader.observe(child)).state, 'completed', 'a menu open after the turn is no work');
    await setMeta({ status: 'working', statusUpdatedAt: start + 8000 });
    assert.equal((await reader.observe(child)).state, 'working', 'active inference still blocks analysis');
    await setMeta({ status: 'shell', statusUpdatedAt: start + 5000 });
    assert.equal((await reader.observe(child)).state, 'working', 'stale shell metadata cannot confirm a newer reply');
    await setMeta({ status: 'shell', statusUpdatedAt: start + 8000 });
    await append([user('background-notification', 8050, '<task-notification>\n<task-id>agent-1</task-id>\n<status>completed</status>\n</task-notification>')]);
    assert.equal((await reader.observe(child)).requestId, 'new', 'background completion notification is not a new human request');
    assert.equal((await reader.observe(child)).state, 'completed', 'notification after the final answer preserves its completion');
    await append([{ type: 'api-request', sessionId, timestamp: stamp(8100) }]);
    assert.equal((await reader.observe(child)).state, 'working', 'a subsequent API request invalidates the old turn-end record');
    await append([{ ...user('agent-handback', 8200, 'Another Claude session sent a message:\n<agent-message>Done</agent-message>'), isMeta: true }, answer(9000)]);
    await setMeta({ status: 'idle', statusUpdatedAt: start + 9000 });
    await capture(submission);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1, 'unchanged background answer does not repeat analysis');
    await append([{ ...answer(10000), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '완료했습니다. 검사 결과를 반영한 7개 에픽입니다.' }] } }, user('late-notification', 10010, '<task-notification>completed</task-notification>')]);
    await capture(submission);
    for (let attempt = 0; calls < 2 && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(calls, 2, 'a new completed answer after background hand-back refreshes the same request');
    assert.equal(service.entries.get('terminal').result.tasks.length, 1, 'background continuation updates one request card');
    await capture(submission);
    assert.equal(calls, 2, 'the final background answer is reviewed only once');
    const repeat = { id: 'repeat', request: 'ㅎㅇ', at: now };
    await capture(repeat); now += 1000; await capture(repeat);
    assert.equal(calls, 2, 'same request submitted again cannot reuse its previous completion');
    await fs.appendFile(log, ' '.repeat(2 * 1024 * 1024) + '\n' + JSON.stringify(answer(100000)) + '\n');
    assert.equal((await reader.observe(child)).state, 'completed', 'a large append is rescanned within the 32 MiB cap without discarding request ownership');
    assert.equal((await reader.observe(child)).source.skippedBytes, 0);
    // Claude's context: the last reply's whole prompt, gone after a compaction until the next reply.
    await append([{ ...answer(100500), message: { role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '완료했습니다.' }], usage: { input_tokens: 2, cache_read_input_tokens: 213000, cache_creation_input_tokens: 998, output_tokens: 10 } } }]);
    assert.deepEqual((({ used, window, percent }) => ({ used, window, percent }))((await reader.observe(child)).context), { used: 214000, window: 1000000, percent: 21.4 }, 'Claude context counts fresh, cached and newly cached input against the model window');
    await append([{ type: 'system', subtype: 'compact_boundary', sessionId, uuid: 'compact', timestamp: stamp(100600) }]);
    assert.equal((await reader.observe(child)).context, null, 'after a compaction the old size is not shown');
    // A Stop hook writes its own record between the answer and stop_hook_summary.
    await append([user('hooked', 110000), answer(111000),
      { type: 'attachment', sessionId, uuid: 'stop-hook', parentUuid: 'answer-111000', timestamp: stamp(111100), attachment: { type: 'hook_success', hookEvent: 'Stop' } },
      { type: 'system', subtype: 'stop_hook_summary', sessionId, uuid: 'hook-summary-2', parentUuid: 'stop-hook', timestamp: stamp(111200) },
      { type: 'system', subtype: 'turn_duration', sessionId, uuid: 'duration-2', parentUuid: 'hook-summary-2', timestamp: stamp(111300) }]);
    await setMeta({ status: 'shell', statusUpdatedAt: start + 111400 });
    assert.equal((await reader.observe(child)).state, 'completed', 'a Stop hook record between the answer and the turn end keeps the chain');
    await append([{ type: 'attachment', sessionId, uuid: 'other-attachment', parentUuid: 'unrelated', timestamp: stamp(111500), attachment: { type: 'hook_success' } }]);
    assert.equal((await reader.observe(child)).state, 'completed', 'an unlinked hook record changes nothing');

    const codexLog = path.join(codexHome, 'sessions/2026/10/21/rollout-test.jsonl');
    await fs.mkdir(path.dirname(codexLog), { recursive: true });
    const event = (type, payload, at = 1000) => ({ type, timestamp: stamp(at), payload });
    const writeCodex = rows => fs.writeFile(codexLog, rows.map(row => JSON.stringify(row) + '\n').join(''));
    const codexReader = new TerminalReviewCompletion({ codexHome, platform: 'darwin', execute: async (command, args) => {
      assert.equal(command, 'lsof'); assert.deepEqual(args, ['-a', '-p', '201', '-Fn']);
      return { stdout: `p201\nn${codexLog}\n` };
    } });
    const codex = { provider: 'codex', pid: 201, startedAt: stamp(0) };
    const codexRows = [event('event_msg', { type: 'task_started', turn_id: 'turn-1' }),
      event('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'fix it' }] }),
      event('response_item', { type: 'function_call', call_id: 'codex-read', name: 'exec_command', arguments: '{}' }, 1100),
      event('response_item', { type: 'function_call_output', call_id: 'codex-read', output: 'Process exited with code 0' }, 1200),
      event('event_msg', { type: 'task_complete', turn_id: 'wrong-turn', last_agent_message: 'wrong' }, 2000)];
    await writeCodex(codexRows);
    assert.notEqual((await codexReader.observe(codex)).state, 'completed', 'completion must match the current Codex turn');
    await fs.appendFile(codexLog, JSON.stringify(event('event_msg', { type: 'task_complete', turn_id: 'turn-1', last_agent_message: 'fixed' }, 3000)) + '\n');
    assert.match((await codexReader.observe(codex)).evidence, /fixed/u);
    assert.equal((await codexReader.observe(codex)).tools.items[0].status, 'returned');
    await fs.appendFile(codexLog, JSON.stringify(event('event_msg', { type: 'task_started', turn_id: 'turn-2' }, 4000)) + '\n');
    assert.equal((await codexReader.observe(codex)).state, 'working');
    // Context and limits as Codex's own log records them.
    await fs.appendFile(codexLog, JSON.stringify(event('event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: 90000, cached_input_tokens: 0, output_tokens: 500, reasoning_output_tokens: 0, total_tokens: 90500 },
      last_token_usage: { input_tokens: 47500, cached_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 0, total_tokens: 47600 }, model_context_window: 475000 },
      rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: 1900000000 }, secondary: { used_percent: 35, window_minutes: 10080, resets_at: 1900500000 }, plan_type: 'pro' } }, 4100)) + '\n');
    const codexSeen = await codexReader.observe(codex);
    assert.deepEqual([codexSeen.context.used, codexSeen.context.window, codexSeen.context.percent], [47500, 475000, 10], 'Codex context is the last prompt against its own window');
    assert.deepEqual([codexSeen.limits.shortWindow.usedPercent, codexSeen.limits.weekly.usedPercent, codexSeen.limits.plan], [12, 35, 'pro'], 'Codex limits come from its own log');
    const ambiguous = new TerminalReviewCompletion({ codexHome, platform: 'darwin', execute: async () => ({ stdout: `n${codexLog}\nn${codexLog.replace('test', 'other')}\n` }) });
    assert.equal((await ambiguous.observe(codex)).available, false, 'ambiguous open logs cannot bind another conversation');
    // Reconnecting while an owned request is running must observe its future
    // completion, without billing for already completed conversation history.
    for (const provider of ['claude', 'codex']) {
      let observed = { available: true, state: 'working', conversationId: 'reconnected', requestId: 'running-before-open', requestAt: start + 100,
        request: '설명해줘', partialEvidence: 'USER: 설명해줘\\nASSISTANT: 내용을 확인하는 중입니다.' };
      let reviews = 0;
      const reconnectOptions = { now: () => start + 5000, file: path.join(root, `reconnect-${provider}.json`),
        manager: () => ({ get: () => ({ id: 'reconnected', creationId: 'epoch', pid: 100, status: 'running' }) }),
        monitor: { scan: () => ({ available: true, processes: [{ provider, pid: 101, ancestorPids: [100] }] }) },
        completion: { observe: async () => observed }, runner: { generateTerminalReview: async () => {
          reviews++; return JSON.stringify({ tasks: [{ requestQuote: '설명해줘', evidenceQuote: '결과를 설명합니다', actual: '설명을 제공했습니다.' }] });
        } } };
      let reconnected = new TerminalReview(reconnectOptions);
      const poll = () => reconnected.capture({ id: 'reconnected', creationId: 'epoch', text: '' });
      await poll(); assert.equal(reviews, 0, 'reconnect does not analyze unfinished history');
      reconnected = new TerminalReview(reconnectOptions);
      await poll(); assert.equal(reviews, 0, 'restoring an observed in-flight turn does not analyze it early');
      observed = { ...observed, state: 'completed', evidence: 'USER: 설명해줘\\nASSISTANT: 결과를 설명합니다. 새 결과의 구체적인 동작과 의미를 설명합니다. ' + '각 단계가 어떤 입력을 받아 무엇을 돌려주는지 차례로 설명합니다. '.repeat(16) }; // Long: summarized.
      await poll(); await new Promise(resolve => setImmediate(resolve));
      assert.equal(reviews, 1, provider + ' completion after reconnect starts analysis');
      await poll(); assert.equal(reviews, 1, 'reconnected completion is analyzed exactly once');
    }
    // /clear while a background shell (or helper AI) still runs: Claude starts a new
    // conversation whose log holds only the /clear command, and its status stays "shell".
    {
      const cleared = 'b7a3f1c2-5d4e-4f6a-8b9c-0d1e2f3a4b5c';
      const clearedLog = path.join(claudeHome, 'projects/-project', `${cleared}.jsonl`);
      const row = (extra, at) => JSON.stringify({ sessionId: cleared, timestamp: stamp(at), ...extra }) + '\n';
      await fs.writeFile(clearedLog, [
        row({ type: 'attachment', uuid: 'c-hook', attachment: { type: 'hook_success', hookEvent: 'SessionStart' } }, 200000),
        row({ type: 'user', uuid: 'c-caveat', isMeta: true, message: { role: 'user', content: '<local-command-caveat>The command below was run directly in Claude Code.</local-command-caveat>' } }, 200001),
        row({ type: 'user', uuid: 'c-clear', message: { role: 'user', content: '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>' } }, 200002),
        row({ type: 'system', subtype: 'local_command', uuid: 'c-local' }, 200003),
      ].join(''));
      for (const status of ['shell', 'busy']) {
        await setMeta({ sessionId: cleared, status, statusUpdatedAt: start + 200004 });
        assert.notEqual((await reader.observe(child)).state, 'working', `after /clear, nothing asked yet: a lasting "${status}" is the old conversation's background work`);
      }
      await fs.appendFile(clearedLog, row({ type: 'api-request' }, 200100));
      assert.equal((await reader.observe(child)).state, 'working', 'once the AI calls its model in the new conversation it works');
      await fs.appendFile(clearedLog, row({ type: 'user', uuid: 'c-ask', message: { role: 'user', content: [{ type: 'text', text: '다음 일' }] } }, 200200));
      assert.equal((await reader.observe(child)).state, 'working', 'a request in the new conversation is work');
      // Claude refuses a session of another account and writes the refusal as its reply
      // (isApiErrorMessage, model <synthetic>) while its status stays "busy": that turn is over.
      await fs.appendFile(clearedLog, row({ type: 'assistant', uuid: 'c-refused', isApiErrorMessage: true, apiError: 'stored_login_refused', error: 'invalid_request',
        message: { role: 'assistant', model: '<synthetic>', stop_reason: 'stop_sequence', content: [{ type: 'text', text: 'This session belongs to another account, so nothing was sent. Send a message to choose which account to use.' }] } }, 200300));
      const refused = await reader.observe(child);
      assert.equal(refused.state, 'interrupted', 'an error Claude wrote as its reply ends the turn, whatever its status says');
      assert.equal(refused.failed, true);
      assert.equal(refused.apiError, 'stored_login_refused');
      assert.equal(refused.evidence, '', 'the error is no answer to review');
      await fs.appendFile(clearedLog, row({ type: 'api-request' }, 200400));
      assert.equal((await reader.observe(child)).state, 'working', 'a retry is work again');
    }
    console.log('PASS native Claude/Codex completion: exact process/turn, no footer, IME echo, partial UTF-8, busy/tool/old-answer rejection, single analysis, nothing asked after /clear is not work, an error written as the reply ends the turn');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
};
