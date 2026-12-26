'use strict';
// The model a chat's model chip shows: read from the AI's own transcript, the last
// model the file names, in file order.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { claudeModelLabel, lineModel, modelFrom } = require('../../src/terminalConversation');

for (const [id, label] of [
  ['claude-opus-5-5', 'Opus 5.5'], ['claude-fable-5-2', 'Fable 5.2'], ['claude-haiku-4-5-20251001', 'Haiku 4.5'],
  ['claude-sonnet-4-20250514', 'Sonnet 4'], ['claude-3-7-sonnet-20250219', 'Sonnet 3.7'],
]) assert.equal(claudeModelLabel(id), label, id);

const reply = (model, extra = {}) => JSON.stringify({ type: 'assistant', isSidechain: false, ...extra, message: { model, role: 'assistant', content: [{ type: 'text', text: 'ok' }] } });
const setModel = text => JSON.stringify({ type: 'user', message: { role: 'user', content: `<local-command-stdout>${text}</local-command-stdout>` } });
const said = text => JSON.stringify({ type: 'user', message: { role: 'user', content: text } });

assert.equal(lineModel('claude', reply('claude-haiku-4-5-20251001')), 'Haiku 4.5');
assert.equal(lineModel('claude', setModel('Set model to `Sonnet 5.5` and saved as your default for new sessions')), 'Sonnet 5.5');
assert.equal(lineModel('claude', setModel('Set model to \u001b[1mOpus 5.5 (1M context)\u001b[22m')), 'Opus 5.5');
assert.equal(lineModel('claude', reply('<synthetic>')), '', 'a synthetic row names no model');
assert.equal(lineModel('claude', reply('claude-haiku-4-5', { isSidechain: true })), '', "a helper AI's row is not the conversation's model");
assert.equal(lineModel('claude', said('"model":"claude-haiku-4-5" Set model to `Haiku 4.5`')), '', 'words the person typed are not a model change');
assert.equal(lineModel('codex', JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-6.1-sol', effort: 'high' } })), 'gpt-6.1-sol · high');
assert.equal(lineModel('codex', JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-6.1-sol' } })), 'gpt-6.1-sol');
assert.equal(lineModel('codex', JSON.stringify({ type: 'response_item', payload: { model: 'gpt-x' } })), '');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-model-'));
try {
  const file = path.join(directory, 'session.jsonl');
  const size = () => fs.statSync(file).size;
  fs.writeFileSync(file, [reply('claude-haiku-4-5-20251001'), said('hi')].join('\n') + '\n');
  let carry = modelFrom('claude', file, 0, size());
  assert.equal(carry.model, 'Haiku 4.5');
  // "/model" is written at once; the chip follows it before any reply.
  fs.appendFileSync(file, setModel('Set model to `Sonnet 5.5` and saved as your default for new sessions') + '\n');
  carry = modelFrom('claude', file, 0, size(), carry);
  assert.equal(carry.model, 'Sonnet 5.5');
  // A line still being written is not read until it is whole.
  const next = reply('claude-opus-5-5');
  fs.appendFileSync(file, next.slice(0, 40));
  carry = modelFrom('claude', file, 0, size(), carry);
  assert.equal(carry.model, 'Sonnet 5.5', 'half a line names no model yet');
  fs.appendFileSync(file, next.slice(40) + '\n');
  carry = modelFrom('claude', file, 0, size(), carry);
  assert.equal(carry.model, 'Opus 5.5');
  assert.deepEqual(modelFrom('claude', file, 0, size()).model, carry.model, 'going on from the carry reads the same as a full scan');
  // Another part of the file starts a fresh scan.
  assert.equal(modelFrom('claude', file, size(), size(), carry).model, '');
} finally { fs.rmSync(directory, { recursive: true, force: true }); }

console.log('PASS chat model chip reads the model from the transcript (labels, /model result, file order, carry, Codex turn record)');
