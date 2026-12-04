'use strict';

const assert = require('assert');
const {
  applyPromptResolution,
  detectChatPrompt,
  detectChoicePrompt,
  detectPendingPrompt,
  reconcilePromptDismissals,
} = require('../../renderer/terminal-prompt');

function registerTerminalPromptTests({ test }) {
  // Screens captured from Claude Code 2.1.336 (repro-check, 2026-12-04).
  const RULE = '─'.repeat(69);
  const FRUIT = [`❯ Use the AskUserQuestion tool once to ask me which fruit I like`, RULE, ' ☐ Fruit ', '', 'Which fruit do you like?', '',
    '❯ 1. Apple', '     A crisp, sweet fruit that comes in many varieties.', '  2. Banana', '     A soft, creamy fruit that is high in potassium.',
    '  3. Cherry', '     A small, tart-to-sweet stone fruit.', '  4. Type something.                             ', RULE, '  5. Chat about this', '',
    'Enter to select · ↑/↓ to navigate · Esc to cancel'].join('\n');
  const SIZE = [RULE, '←  ☒ Color  ☒ Size  ✔ Submit  →', '', 'Size?', '', '❯ 1. [✔] Small', '         A small size.', '  2. [ ] Large',
    '         A large size.', '  3. [ ] Type something', '     Submit', RULE, '  4. Chat about this', '', 'Enter to select · Tab/Arrow keys to navigate · Esc to cancel'].join('\n');
  test('Claude의 질문 화면(AskUserQuestion)을 질문과 번호 선택지로 읽는다', () => {
    const fruit = detectChoicePrompt(FRUIT);
    assert.equal(fruit.kind, 'choice');
    assert.equal(fruit.title, 'Fruit');
    assert.equal(fruit.question, 'Which fruit do you like?');
    assert.deepEqual(fruit.choices.map(choice => [choice.key, choice.label]), [['1', 'Apple'], ['2', 'Banana'], ['3', 'Cherry'], ['4', 'Type something.'], ['5', 'Chat about this']]);
    assert.equal(fruit.choices[1].description, 'A soft, creamy fruit that is high in potassium.');
    assert.equal(fruit.choices[3].free, true, 'typing an answer is left to the terminal');
    assert.equal(fruit.multi, false);
    const size = detectChoicePrompt(SIZE);
    assert.equal(size.question, 'Size?');
    assert.equal(size.multi, true);
    assert.deepEqual(size.tabs.map(tab => tab.label), ['Color', 'Size', 'Submit']);
    assert.equal(size.choices[0].checked, true);
    assert.equal(size.choices[1].checked, false);
    assert.deepEqual(size.choices.at(-1), { id: 'next', key: 'Tab', label: 'Next', next: true }, 'a multi-select page goes on with Tab');
    assert.notEqual(size.fingerprint, detectChoicePrompt(SIZE.replace('[✔] Small', '[ ] Small')).fingerprint, 'a tick changes the fingerprint');
    assert.equal(detectChatPrompt(FRUIT).kind, 'choice');
    assert.equal(detectPendingPrompt(FRUIT), null, 'the terminal popup detector is unchanged');
  });
  test('Claude의 권한 확인 화면도 선택지로 읽는다', () => {
    const prompt = detectChoicePrompt([' Bash command', '   curl -sI https://example.com', '', ' Do you want to proceed?', ' ❯ 1. Yes',
      "   2. Yes, and don't ask again for curl commands in this project", '   3. No, and tell Claude what to do differently (esc)'].join('\n'));
    assert.equal(prompt.question, 'Do you want to proceed?');
    assert.deepEqual(prompt.choices.map(choice => choice.key), ['1', '2', '3']);
  });
  test('대화 속 번호 목록이나 입력창의 글은 질문으로 읽지 않는다', () => {
    const box = ['⏺ Here are the steps:', '  1. Install', '  2. Build', '  3. Test', '', '✻ Baked for 3s', RULE, '❯ ', RULE, '  ⏵⏵ auto mode on'].join('\n');
    assert.equal(detectChoicePrompt(box), null);
    const echoed = ['❯ 1. fix the build', '  2. then run tests', '', '⏺ Done.', RULE, '❯ next', RULE].join('\n');
    assert.equal(detectChoicePrompt(echoed), null, "the person's own numbered request and the input box below it");
    const queued = ['❯ QUEUED ONE say plum', '  ⎿  Queued · ctrl+enter to send now', RULE, '❯ Press up to edit queued messages', RULE].join('\n');
    assert.equal(detectChoicePrompt(queued), null);
    assert.equal(detectChoicePrompt(FRUIT.replace(/Enter to select[^\n]*/u, '').replace('Which fruit do you like?', 'Fruits')), null, 'no footer and no question mark');
  });
  test('Codex 파일 수정 승인 화면을 선택 가능한 세 가지 동작으로 감지한다', () => {
    const prompt = detectPendingPrompt(`\u001b[2J
 Edited .planning/loops/order-live-verify/
research/p3-task2-report.md → /mnt/d/approval-loop-
worktrees/cras-backend/order-live-orch/order-
live-verify/.planning/loops/order-live-verify/
research/p3-task2-report.md (+0 -0)

 Would you like to make the following edits?

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for these files
     (a)
  3. No, and tell Codex what to do differently
     (esc)`);

    assert.ok(prompt);
    assert.equal(prompt.kind, 'codex-edit-approval');
    assert.match(prompt.detail, /p3-task2-report\.md/);
    assert.deepEqual(prompt.choices.map(choice => [choice.id, choice.key]), [
      ['proceed', 'y'],
      ['always', 'a'],
      ['reject', 'Escape'],
    ]);
  });

  test('과거 터미널 기록에만 남은 파일 승인 문구는 활성 요청으로 감지하지 않는다', () => {
    const prompt = detectPendingPrompt(`Would you like to make the following edits?
1. Yes, proceed (y)
2. Yes, and don't ask again for these files (a)
3. No, and tell Codex what to do differently (esc)
${'작업을 계속 진행해 완료했습니다. '.repeat(400)}`);
    assert.equal(prompt, null);
  });

  test('팝업에서 처리한 정확한 터미널 요청은 대시보드 대기 상태와 재전송 경로에서 함께 제거한다', () => {
    const pendingPrompts = new Map([
      ['session-a', {
        fingerprint: 'codex-edit:src/a.js',
        target: { id: 'terminal-a', terminalId: 'terminal-a' },
      }],
      ['session-b', {
        fingerprint: 'codex-edit:src/b.js',
        target: { id: 'terminal-b', terminalId: 'terminal-b' },
      }],
    ]);
    const dismissals = new Map();
    const result = applyPromptResolution(pendingPrompts, dismissals, {
      sessionId: 'session-a',
      terminalId: 'terminal-a',
      targetId: 'terminal-a',
      fingerprint: 'codex-edit:src/a.js',
      choiceId: 'reject',
      requiresText: true,
    });

    assert.deepEqual(result, {
      ok: true,
      changed: true,
      sessionId: 'session-a',
      terminalId: 'terminal-a',
      targetId: 'terminal-a',
      fingerprint: 'codex-edit:src/a.js',
      choiceId: 'reject',
      requiresText: true,
    });
    assert.equal(pendingPrompts.has('session-a'), false);
    assert.equal(pendingPrompts.has('session-b'), true, '다른 세션의 요청은 유지해야 합니다.');
    assert.equal(dismissals.get('terminal-a'), 'codex-edit:src/a.js');
  });

  test('해결 tombstone은 같은 출력이 남아 있는 동안만 유지되고 새 prompt lifecycle 전에 정리된다', () => {
    const pendingPrompts = new Map([
      ['session-a', {
        fingerprint: 'codex-edit:src/new.js',
        target: { id: 'terminal-a', terminalId: 'terminal-a' },
      }],
    ]);
    const dismissals = new Map();
    const stale = applyPromptResolution(pendingPrompts, dismissals, {
      sessionId: 'session-a',
      terminalId: 'terminal-a',
      targetId: 'terminal-a',
      fingerprint: 'codex-edit:src/old.js',
    });
    assert.equal(stale.changed, false, '이전 응답 이벤트가 새 요청을 지우면 안 됩니다.');
    assert.equal(pendingPrompts.has('session-a'), true);
    assert.equal(reconcilePromptDismissals(dismissals, new Map([
      ['terminal-a', 'codex-edit:src/old.js'],
    ])), 0, '같은 승인 화면이 replay에 남아 있으면 재노출을 막아야 합니다.');
    assert.equal(reconcilePromptDismissals(dismissals, new Map()), 0, '일시적으로 읽지 못한 target의 tombstone을 지우면 안 됩니다.');
    assert.equal(reconcilePromptDismissals(dismissals, new Map([
      ['terminal-a', 'codex-edit:src/new.js'],
    ])), 1, '새 fingerprint가 관측되면 이전 tombstone을 제거해야 합니다.');
    assert.equal(dismissals.size, 0);
  });
}

module.exports = { registerTerminalPromptTests };
