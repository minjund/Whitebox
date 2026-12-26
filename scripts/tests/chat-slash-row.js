'use strict';
// A "/" command the person ran is a message of theirs in the chat (full history),
// not in the dashboard's request text (src/agentMonitor/claudeParser.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseClaude } = require('../../src/agentMonitor');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-slash-'));
const file = path.join(dir, 'session.jsonl');
const at = second => `2026-12-22T06:45:${String(second).padStart(2, '0')}.000Z`;
let parent = null, n = 0;
const row = (type, content, extra = {}) => {
  const uuid = `u${++n}`;
  const line = { parentUuid: parent, isSidechain: false, type, uuid, timestamp: at(n), sessionId: 's1', cwd: dir, message: { role: type === 'assistant' ? 'assistant' : 'user', content, ...(type === 'assistant' ? { model: 'claude-haiku-5-5' } : {}) }, ...extra };
  parent = uuid;
  return JSON.stringify(line);
};
fs.writeFileSync(file, [
  row('user', 'Write an essay.'),
  row('assistant', [{ type: 'text', text: 'Salt...' }]),
  row('user', '<command-message>mark</command-message>\n<command-name>/mark</command-name>'),
  row('user', [{ type: 'text', text: 'Reply with only the word SLASHMARK.\n' }], { isMeta: true }),
  row('assistant', [{ type: 'text', text: 'SLASHMARK' }]),
  row('user', '<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>12</command-args>'),
  row('assistant', [{ type: 'text', text: 'Reviewed.' }]),
  row('user', '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args></command-args>'),
  row('user', '<local-command-stdout>Set model to Haiku 5.5</local-command-stdout>'),
  // Claude's own commands are system rows: the command, then what it printed.
  JSON.stringify({ type: 'system', subtype: 'local_command', uuid: 'c1', timestamp: at(40), content: '<command-name>/context</command-name>\n  <command-message>context</command-message>\n  <command-args></command-args>' }),
  JSON.stringify({ type: 'system', subtype: 'local_command', uuid: 'c2', timestamp: at(41), content: '<local-command-stdout> \u001b[1mContext usage\u001b[22m\n⛁ Messages: 13.5k (1%)</local-command-stdout>' }),
  JSON.stringify({ type: 'system', subtype: 'local_command', uuid: 'c3', timestamp: at(42), content: '<command-name>/model</command-name>\n<command-args></command-args>' }),
  JSON.stringify({ type: 'system', subtype: 'local_command', uuid: 'c4', timestamp: at(43), content: '<local-command-stdout>Set model to Opus</local-command-stdout>' }),
].join('\n') + '\n');
const stat = fs.statSync(file);
const users = options => (parseClaude({ file, mtimeMs: stat.mtimeMs, size: stat.size }, options).messages || []).filter(message => message.role === 'user').map(message => message.text);
assert.deepEqual(users({ fullHistory: true, thinking: true }).filter(text => !text.startsWith('<bash-stdout>')), ['Write an essay.', '/mark', '/review 12', '/context'],
  'the chat shows the commands typed, with their words; the command\'s own prompt and /model stay out');
assert.deepEqual(users({}), ['Write an essay.'], 'the dashboard\'s request text is unchanged');
const { chatRows } = require('../../src/terminalConversation');
const rows = chatRows(parseClaude({ file, mtimeMs: stat.mtimeMs, size: stat.size }, { fullHistory: true, thinking: true }).messages);
assert.deepEqual(rows.filter(item => item.role === 'event').map(item => [item.kind, item.text]), [['output', 'Context usage\n⛁ Messages: 13.5k (1%)']],
  'a built-in command\'s print-out is its output row, without terminal colors; /model\'s is not');
assert.ok(rows.some(item => item.role === 'user' && item.text === '/context'), 'and the command is the person\'s message');
fs.rmSync(dir, { recursive: true, force: true });
console.log('PASS chat slash row: a "/" command is the person\'s message in the chat and a built-in one shows its print-out; the expanded prompt and /model do not');
