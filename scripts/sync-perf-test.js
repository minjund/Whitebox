'use strict';
// Panel refresh cost and the Codex states it reports:
// - a log is read in slices; rows split across a slice boundary (including
//   multibyte text) parse, and evidence offsets still point at the exact bytes;
// - at most three terminals are observed at once;
// - a Codex turn that ended on an error is over (not "working" until the next request);
// - Codex plan and MCP tool approvals are "waiting";
// - `npx @openai/codex` is followed to the native process that owns the log;
// - a Codex subagent's extra open rollout does not unbind the known log;
// - a stale roster says how old it is, what holds the queue, and the last slow refresh's steps.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerminalReviewCompletion } = require('../src/terminalReviewCompletion');
const { TerminalActivity, providerActivity } = require('../src/terminalActivity');
const { TerminalCollaboration, SLOW_SYNC_MS } = require('../src/terminalCollaboration');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sync-perf-'));
const line = value => `${JSON.stringify(value)}\n`;
const at = second => new Date(Date.UTC(2026, 10, 30, 0, 0, second)).toISOString();

(async () => {
  // A Codex rollout well past one 1 MB slice, with Korean text in every row so
  // multibyte characters straddle slice boundaries.
  const codexHome = path.join(dir, 'codex');
  const rollout = path.join(codexHome, 'sessions', '2026', '11', '30', 'rollout-test.jsonl');
  fs.mkdirSync(path.dirname(rollout), { recursive: true });
  // An earlier turn fills the first ~2 MB; the measured turn's rows straddle
  // the 2 MB slice boundary, every row carrying Korean text.
  const filler = '가나다라마바사아자차카타파하'.repeat(40);
  const commentary = (second, value) => line({ timestamp: at(second), type: 'response_item', payload: { type: 'message', role: 'assistant', channel: 'commentary', content: [{ type: 'output_text', text: value }] } });
  let text = line({ timestamp: at(0), type: 'event_msg', payload: { type: 'task_started', turn_id: 't0' } })
    + line({ timestamp: at(0), type: 'event_msg', payload: { type: 'user_message', message: '앞 작업' } });
  for (let index = 0; Buffer.byteLength(text) < 2 * 1024 * 1024 - 20 * 1024; index += 1) text += commentary(0, `${index} ${filler}`);
  text += line({ timestamp: at(0), type: 'event_msg', payload: { type: 'task_complete', turn_id: 't0', last_agent_message: '앞 작업 끝' } })
    + line({ timestamp: at(1), type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } })
    + line({ timestamp: at(1), type: 'event_msg', payload: { type: 'user_message', message: '로그를 나눠 읽어도 같은지 봐 줘' } });
  for (let index = 0; index < 60; index += 1) text += commentary(2, `${index} ${filler}`);
  const boundary = 2 * 1024 * 1024;
  assert.ok(Buffer.byteLength(text) > boundary + 10 * 1024, 'the measured turn crosses a slice boundary');
  text += line({ timestamp: at(3), type: 'response_item', payload: { type: 'message', role: 'assistant', channel: 'final', content: [{ type: 'output_text', text: '끝까지 읽었어요 ✅' }] } })
    + line({ timestamp: at(4), type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1', last_agent_message: '끝까지 읽었어요 ✅' } });
  fs.writeFileSync(rollout, text);
  const reader = new TerminalReviewCompletion({ codexHome });
  const state = await reader.logState(rollout, 'codex');
  assert.equal(state.complete, true, 'the turn read across several slices completes');
  assert.equal(state.answer, '끝까지 읽었어요 ✅', 'multibyte text split by a slice boundary is intact');
  const records = await reader.evidence.readScoped(rollout, state.requestId);
  assert.ok(records.length >= 60, 'every row of the turn is indexed');
  assert.ok(records.every(record => typeof record.text === 'string'), 'evidence re-read from the recorded offsets matches its digests');
  // An appended turn continues from the carried partial line.
  fs.appendFileSync(rollout, line({ timestamp: at(5), type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }).slice(0, 20));
  await reader.logState(rollout, 'codex');
  fs.appendFileSync(rollout, line({ timestamp: at(5), type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }).slice(20)
    + line({ timestamp: at(6), type: 'event_msg', payload: { type: 'user_message', message: '이어서' } }));
  const next = await reader.logState(rollout, 'codex');
  assert.equal(next.request, '이어서', 'a row split between two reads is parsed once it is complete');
  assert.equal(next.complete, false);

  // A turn that ended on an error has no final message: it is over.
  fs.appendFileSync(rollout, line({ timestamp: at(7), type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2', last_agent_message: null } }));
  const failed = await reader.logState(rollout, 'codex');
  assert.equal(failed.aborted, true, 'an error-ended Codex turn is not left running');
  assert.equal(failed.failed, true);
  assert.equal(providerActivity({ text: '› ', native: { available: true, state: 'interrupted', requestId: 't2' }, provider: 'codex' }), 'idle');
  fs.appendFileSync(rollout, line({ timestamp: at(8), type: 'event_msg', payload: { type: 'task_started', turn_id: 't3' } }));
  assert.equal((await reader.logState(rollout, 'codex')).failed, false, 'the next turn starts clean');

  // Codex approvals that need an answer.
  const plan = 'Implement this plan?\n\n› 1. Yes, implement this plan  Switch to Default and start coding.\n  2. Yes, clear context and implement\n  3. No, stay in Plan mode';
  assert.equal(providerActivity({ text: plan, provider: 'codex', native: { available: true, state: 'completed', requestId: 'x' } }), 'waiting', 'plan approval waits for the user');
  const mcp = '  Allow the github MCP server to run tool "create_issue"?\n\n› 1. Allow\n  2. Allow for this session\n  3. Cancel';
  assert.equal(providerActivity({ text: mcp, provider: 'codex' }), 'waiting', 'an MCP tool approval waits for the user');
  assert.equal(providerActivity({ text: 'Should I allow retries?\n1. retries cost money\n2. they hide errors\n› ', provider: 'codex' }), 'idle', 'a question in an answer with a numbered list is not a dialog');

  // npx: node → node → native codex. The native process owns the log.
  const table = ['100 1 100 100 Ss 00:10 /bin/zsh /bin/zsh',
    '300 100 300 300 S+ 00:09 /usr/local/bin/node node /usr/local/bin/npx @openai/codex',
    '301 300 300 300 S+ 00:09 /usr/local/bin/node node /tmp/_npx/x/node_modules/.bin/codex',
    '302 301 300 300 S+ 00:09 /tmp/_npx/x/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex /tmp/_npx/x/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex'].join('\n');
  const observed = [];
  const npx = new TerminalActivity({ platform: 'darwin', now: () => 10000, execute: async () => ({ stdout: table }),
    completion: { observe: async child => { observed.push(child.pid); return { available: false }; } } });
  await npx.observe([{ id: 'n', creationId: 'c', pid: 100 }], new Map());
  assert.deepEqual(observed, [302], 'the native codex under npx is the one whose log is read');

  // Claude that restarted itself: the inner process owns the log.
  const restarted = ['100 1 100 100 Ss 00:10 /bin/zsh /bin/zsh', '400 100 400 400 S+ 00:09 /Users/me/.loca /Users/me/.local/bin/claude --model haiku',
    '401 400 400 400 S+ 00:05 /Users/me/.loca /Users/me/.local/share/claude/versions/2.1.357 --model haiku'].join('\n');
  const again = new TerminalActivity({ platform: 'darwin', now: () => 10000, execute: async () => ({ stdout: restarted }),
    completion: { observe: async child => { observed.push(child.pid); return { available: false }; } } });
  await again.observe([{ id: 'n', creationId: 'c', pid: 100 }], new Map());
  assert.equal(observed.at(-1), 401, 'the restarted Claude is the one whose log is read');

  // At most three terminals are observed at once.
  let active = 0, peak = 0;
  const shells = Array.from({ length: 10 }, (_, index) => `${500 + index} 1 ${500 + index} ${500 + index} Ss 00:10 /bin/zsh /bin/zsh\n${600 + index} ${500 + index} ${600 + index} ${600 + index} S+ 00:09 /opt/bin/claude claude`).join('\n');
  const limited = new TerminalActivity({ platform: 'darwin', now: () => 10000, execute: async () => ({ stdout: shells }),
    completion: { observe: async () => { active += 1; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 10)); active -= 1; return { available: false }; } } });
  const results = await limited.observe(Array.from({ length: 10 }, (_, index) => ({ id: `s${index}`, creationId: 'c', pid: 500 + index })), new Map());
  assert.equal(results.size, 10, 'every terminal is still observed');
  assert.equal(peak, 3, 'no more than three logs are read at the same time');

  // A Codex subagent keeps a second rollout open in the same process.
  const other = path.join(path.dirname(rollout), 'rollout-subagent.jsonl');
  fs.writeFileSync(other, line({ timestamp: at(1), type: 'event_msg', payload: { type: 'task_started', turn_id: 's1' } }));
  let open = [rollout];
  const lsof = new TerminalReviewCompletion({ codexHome, platform: 'darwin', execute: async () => ({ stdout: open.map(file => `n${file}`).join('\n') }) });
  const child = { provider: 'codex', pid: 42, startedAt: 'a' };
  assert.equal((await lsof.observe(child)).source.file, rollout);
  open = [rollout, other];
  lsof.paths.get('42:a').checkedAt = 0;
  assert.equal((await lsof.observe(child)).source?.file, rollout, 'the known log stays bound while a subagent log is also open');
  const fresh = new TerminalReviewCompletion({ codexHome, platform: 'darwin', execute: async () => ({ stdout: open.map(file => `n${file}`).join('\n') }) });
  assert.equal((await fresh.observe(child)).available, false, 'a first look at two logs is still ambiguous');

  // Stale roster diagnostics.
  let clock = 1_000_000;
  const collaboration = new TerminalCollaboration({ manager: () => ({ list: async () => [], get: async () => null }), directory: path.join(dir, 'collab'), enableControl: false,
    now: () => clock, monitor: { scan: () => ({ available: true, processes: [], activityRows: [] }) }, activity: { observe: async () => { clock += SLOW_SYNC_MS + 500; return new Map(); } },
    onSlow: record => slow.push(record) });
  const slow = [];
  await collaboration.sync({ groups: [] });
  assert.equal(slow.length, 1, 'a refresh over the limit is reported');
  assert.match(slow[0].steps.join(', '), /activity \(0 terminals\) \d+ms/u, 'with the time of each step');
  clock += 42_000;
  let release;
  const held = collaboration.serialize(() => new Promise(resolve => { release = resolve; }), 'chatSend');
  await new Promise(resolve => setImmediate(resolve));
  clock += 7_000;
  assert.match(collaboration.staleness(), /^last refresh 49s ago; chatSend has run for 7s; last slow refresh \d+ms: /u, 'the stale message names its age, the holder and the slow steps');
  release(); await held;
  assert.equal(collaboration.running, null, 'the queue holder is cleared');
  // The window's own refresh got stuck and was restarted: the stale message says where.
  await collaboration.sync({ groups: [], stalled: { step: 'new-terminal', ms: 16000 } });
  clock += 31_000;
  assert.match(collaboration.staleness(), /window refresh was stuck at new-terminal for 16s/u);
  // The renderer restarts a refresh stuck past 15 s and drops its late result.
  const workspace = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'terminal-workspace.js'), 'utf8');
  assert.match(workspace, /const SYNC_STALL_MS = 15000;/u);
  assert.match(workspace, /if \(collaborationSync && age < SYNC_STALL_MS\) return collaborationSync;/u, 'a stuck refresh does not block the next one forever');
  assert.match(workspace, /if \(!current\(\)\) return;/u, 'a replaced refresh does not apply its late result');
  assert.doesNotMatch(workspace, /panelSyncBusy/u, 'the timer no longer waits on a flag a stuck refresh never clears');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS sync perf: sliced log reads (multibyte across slices, exact evidence offsets, split rows), three logs at a time, error-ended Codex turns end, Codex plan/MCP approvals wait, npx followed to native codex, subagent rollout keeps the known log, stale roster names age, queue holder, slow steps and where the window refresh stuck; a stuck window refresh is replaced');
})().catch(error => { console.error(error); process.exit(1); });
