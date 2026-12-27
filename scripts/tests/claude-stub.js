#!/usr/bin/env node
'use strict';
// A stand-in for Claude Code 2.1.357 in a real terminal: its input box, /exit,
// sessions/<pid>.json, transcripts, --resume with and without --fork-session, and
// the SDK "initialize" answer. It sends nothing anywhere. What the real one does
// was read from it with temporary homes. `stub.json` in the account's folder says
// what goes wrong there.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const args = process.argv.slice(2), value = name => { const at = args.indexOf(name); return at < 0 ? '' : args[at + 1]; };
const dir = process.env.CLAUDE_CONFIG_DIR || path.join(process.env.HOME, '.claude');
let odd = {}; try { odd = JSON.parse(fs.readFileSync(path.join(dir, 'stub.json'), 'utf8')); } catch { /* Nothing goes wrong. */ }
const print = args.includes('-p');
if (args.includes('--help')) { process.stdout.write('  --permission-mode <mode>  Permission mode (choices: "acceptEdits", "auto", "bypassPermissions", "manual", "plan")\n'); process.exit(0); }
fs.appendFileSync(path.join(process.env.HOME, 'runs.jsonl'), `${JSON.stringify({ args, print, dir: process.env.CLAUDE_CONFIG_DIR || null, codeMode: process.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE || null })}\n`);
// A long folder name is cut and gets a hash; the stand-in's is always the same.
const folderOf = at => { const name = at.replace(/[^a-zA-Z0-9]/gu, '-'); return path.join(dir, 'projects', name.length > 200 ? `${name.slice(0, 200)}-tryan9` : name); };
let cwd = process.cwd(), projects = folderOf(cwd), promptedAt = 0;
const wanted = value('--resume'), source = wanted && (wanted.startsWith('/') ? wanted : path.join(projects, `${wanted}.jsonl`));
if (source && !fs.existsSync(source) || print && odd.refuses) { process.stderr.write(`No conversation found with session ID: ${wanted}\n`); process.exit(1); }
const models = odd.models || [['default', 'Default (recommended)', 'Opus 5.6'], ['opus', 'Opus', 'Opus 5.6'], ['sonnet', 'Sonnet', 'Sonnet 5.6']];
if (print) {
  process.stdin.once('data', () => {
    process.stdout.write(`${JSON.stringify({ type: 'control_response', response: { subtype: 'success', response: { models: models.map(([id, row, name]) => ({ value: id, displayName: row, description: `${name} · Fixture`, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] })) } } })}\n`);
  });
} else if (odd.crashes) { process.stdout.write('Error: it fell over\n'); process.exit(3); } else interactive();

function interactive() {
  const rows = source ? fs.readFileSync(source, 'utf8').split('\n').filter(line => line.endsWith('}')).map(line => JSON.parse(line)) : [];
  const fork = args.includes('--fork-session') || !source;
  let sessionId = fork ? value('--session-id') || randomUUID() : rows.findLast(row => row.sessionId)?.sessionId || wanted;
  let file = fork ? path.join(projects, `${sessionId}.jsonl`) : source, copied = !fork;
  let mode = value('--permission-mode') || (args.includes('--dangerously-skip-permissions') ? 'bypassPermissions' : odd.mode || 'auto');
  let box = '', note = '', question = odd.question || '';
  const model = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' }[value('--model')] || rows.findLast(row => row.type === 'assistant')?.message.model || 'claude-opus-5-6';
  const effort = value('--effort') || 'medium', name = /sonnet/u.test(model) ? 'Sonnet 5.6' : 'Opus 5.6';
  const session = path.join(dir, 'sessions', `${process.pid}.json`), startedAt = Date.now();
  const status = state => { fs.mkdirSync(path.dirname(session), { recursive: true }); fs.writeFileSync(session, JSON.stringify({ pid: process.pid, sessionId, cwd, startedAt, ...(promptedAt && !odd.noNote ? { promptedAt } : {}), kind: 'interactive', status: state, statusUpdatedAt: Date.now() })); };
  const save = added => {
    fs.mkdirSync(projects, { recursive: true });
    if (!copied) { copied = true; fs.writeFileSync(file, rows.map(row => `${JSON.stringify({ ...row, sessionId })}\n`).join('')); }
    for (const row of added) { rows.push(row); fs.appendFileSync(file, `${JSON.stringify(row)}\n`); }
  };
  const draw = () => {
    const wide = process.stdout.columns || 100, rule = '─'.repeat(wide), out = [' ▐▛███▛█   Claude Code v2.1.357', `▝▜██████▀  ${name} with ${effort} effort · Claude Max`, ' ▝▝   ▝▝   ~/work', ''];
    for (const row of rows.filter(item => item.message).slice(-8)) out.push(`${row.type === 'user' ? '❯' : '⏺'} ${typeof row.message.content === 'string' ? row.message.content : row.message.content[0].text}`, '');
    if (note) out.push(note, '');
    if (question === 'account') out.push(rule, ' This session belongs to another account', '', ' ❯ 1. Copy it to this account and continue', '   2. No, exit', '', ' Enter to confirm · Esc to cancel');
    else if (question === 'strange') out.push(' Something this app has never seen', '', ' Press x to go on');
    else if (question === 'leave') out.push(rule, ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel · Tab to amend');
    else out.push(...(box === '/exit' ? ['  ❯ /exit                       Exit the CLI', '    /context                    Show what fills the context'] : []), rule, `❯ ${box}`, rule,
      { auto: '  ⏵⏵ auto mode on (shift+tab to cycle)', plan: '  ⏸ plan mode on (shift+tab to cycle)', bypassPermissions: '  ⏵⏵ bypass permissions on (shift+tab to cycle)', acceptEdits: '  ⏵⏵ accept edits on (shift+tab to cycle)' }[mode] || '  ⏸ manual mode on');
    process.stdout.write(`\x1b[2J\x1b[H${out.join('\r\n')}${question ? '' : `\x1b[1A\r\x1b[${2 + box.length}C`}`);
  };
  // The file goes along when the session changes its folder (/cd, a worktree).
  const move = to => {
    const next = path.join(folderOf(to), `${sessionId}.jsonl`); fs.mkdirSync(path.dirname(next), { recursive: true }); fs.renameSync(file, next);
    file = next; cwd = to; projects = path.dirname(next); fs.appendFileSync(file, `${JSON.stringify({ type: 'relocated', sessionId, relocatedCwd: to })}\n`);
  };
  const leave = code => {
    // Some versions write the command itself into the transcript.
    if (odd.exitRows && fs.existsSync(file)) for (const content of ['<command-name>/exit</command-name>\n<command-message>exit</command-message>\n<command-args></command-args>', '<local-command-stdout>Bye!</local-command-stdout>'])
      fs.appendFileSync(file, `${JSON.stringify({ type: 'user', uuid: randomUUID(), sessionId, cwd, timestamp: new Date().toISOString(), isSidechain: false, message: { role: 'user', content } })}\n`);
    if (odd.movesOnExit) move(path.join(cwd, 'elsewhere'));
    if (odd.losesOnExit) fs.rmSync(file); process.stdin.setRawMode(false); fs.rmSync(session, { force: true }); process.stdout.write(`\x1b[?2004l\x1b[2J\x1b[H\r\nResume this session with:\r\nclaude --resume ${sessionId}\r\n`); process.exit(code); };
  const send = text => {
    promptedAt = Date.now();
    const at = new Date().toISOString(), base = { sessionId, timestamp: at, cwd, version: '2.1.357', isSidechain: false }, parentUuid = rows.findLast(row => row.uuid)?.uuid || null, asked = randomUUID();
    if (odd.busy) { save([{ ...base, type: 'user', uuid: asked, parentUuid, permissionMode: mode, message: { role: 'user', content: text } }]); status('busy'); draw(); return; }
    const answered = randomUUID(), count = rows.filter(row => row.type === 'user').length + 1;
    save([{ type: 'permission-mode', permissionMode: mode, sessionId }, { ...base, type: 'user', uuid: asked, parentUuid, permissionMode: mode, message: { role: 'user', content: text } },
      { ...base, type: 'assistant', uuid: answered, parentUuid: asked, requestId: `req_${answered}`, effort, message: { id: `msg_${answered}`, type: 'message', role: 'assistant', model, stop_reason: 'end_turn', content: [{ type: 'text', text: `reply ${count} from ${path.basename(dir)}` }], usage: { input_tokens: 10, output_tokens: 3 } } },
      { ...base, type: 'system', subtype: 'turn_duration', uuid: randomUUID(), parentUuid: answered, durationMs: 5 }]);
    status(odd.background ? 'shell' : 'idle'); draw();
  };
  if (odd.signedOut) note = 'Not logged in · Please run /login';
  process.stdin.setRawMode(true); process.stdout.write('\x1b[?2004h'); status('idle'); draw();
  process.on('SIGTERM', () => leave(143));
  let pasting = false;
  process.stdin.on('data', data => {
    for (const key of String(data).match(/\x1b\[20[01]~|\x1b\[[ABCD]|[\s\S]/gu) || []) {
      if (key === '\x1b[200~') pasting = true;
      else if (key === '\x1b[201~') pasting = false;
      else if (question === 'strange') { if (key === 'x') question = ''; }
      else if (question) {
        if (key === '2' || key === '\x1b') { if (question === 'account') return leave(0); question = ''; }
        else if (key === '1' || key === '\r') { if (question === 'leave') return leave(0); question = ''; if (odd.newId) { sessionId = randomUUID(); file = path.join(projects, `${sessionId}.jsonl`); status('idle'); } }
      } else if (key === '\r' && !pasting) {
        const text = box; box = '';
        if (text === '/exit') { if (odd.asksToLeave) question = 'leave'; else return leave(0); } else if (text.startsWith('/cd ')) { move(path.resolve(cwd, text.slice(4))); status('idle'); } else if (text) send(text);
      } else if (key === '\x7f') box = box.slice(0, -1);
      else if (key >= ' ' && !key.startsWith('\x1b')) box += key;
    }
    draw();
  });
}
