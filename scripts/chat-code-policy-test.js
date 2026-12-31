'use strict';
// "코드로 보기" (src/chatCodePolicy.js): which changes are read and sent, the
// request it makes, and the lines it shows. No AI runs: the runner is faked.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { ChatCodePolicy, hunksOf, patchHunks, inside, placeOf, locate, commandFor, answerOf, CREDENTIAL, BLOCKED } = require('../src/chatCodePolicy');

(async () => {
  // Claude edits, writes and multi-edits; Codex patches.
  assert.deepEqual(hunksOf('Edit', { file_path: '/p/a.js', old_string: 'a', new_string: 'b' }), [{ file: '/p/a.js', before: 'a', after: 'b' }]);
  assert.deepEqual(hunksOf('MultiEdit', JSON.stringify({ file_path: 'a.js', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4' }] })).map(hunk => hunk.after), ['2', '4']);
  assert.deepEqual(hunksOf('Write', { file_path: 'n.js', content: 'x' }), [{ file: 'n.js', before: '', after: 'x' }]);
  assert.deepEqual(hunksOf('Bash', { command: 'rm -rf x' }), [], 'a command is not code');
  const patch = ['*** Begin Patch', '*** Update File: src/a.js', '@@ function f', ' keep', '-old', '+new', '@@', ' two', '+three', '*** Add File: src/b.js', '+made', '*** Delete File: src/c.js', '*** End Patch'].join('\n');
  assert.deepEqual(patchHunks(patch), [
    { file: 'src/a.js', before: 'keep\nold', after: 'keep\nnew' },
    { file: 'src/a.js', before: 'two', after: 'two\nthree' },
    { file: 'src/b.js', before: '', after: 'made' },
  ]);
  assert.equal(hunksOf('apply_patch', JSON.stringify({ input: patch })).length, 3, 'a patch inside function arguments');
  assert.equal(hunksOf('apply_patch', patch).length, 3, 'a raw patch');

  // Only files inside the folder, never secrets, and not through a link.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-policy-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-policy-out-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'pay.js'), ['function charge(order) {', '  if (order.total <= 0) return null;', '  return bill(order);', '}', ''].join('\n'));
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=1');
  fs.writeFileSync(path.join(outside, 'x.js'), 'x');
  fs.symlinkSync(outside, path.join(root, 'linked'));
  assert.equal(inside(root, 'src/pay.js')?.rel, 'src/pay.js');
  assert.equal(inside(root, path.join(root, 'src', 'pay.js'))?.rel, 'src/pay.js', 'an absolute path inside');
  assert.equal(inside(root, 'src/new.js')?.rel, 'src/new.js', 'a file not made yet, in a folder inside');
  assert.equal(inside(root, '../x.js'), null);
  assert.equal(inside(root, path.join(outside, 'x.js')), null);
  assert.equal(inside(root, 'linked/x.js'), null, 'a link out of the folder');
  assert.equal(inside(root, '.env'), null);
  assert.equal(inside(root, 'config/server.key'), null);
  // Outside the folder: only inside the git repository that holds the file
  // (a worktree or sibling project), never a temp, dot or home folder itself.
  const repo = path.join(outside, 'sibling');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.git'));
  fs.writeFileSync(path.join(repo, 'src', 'rules.ts'), 'export const limit = 3;\n');
  fs.writeFileSync(path.join(repo, '.env'), 'X=1');
  const open = { home: '/nowhere-home', temps: [] };
  const sibling = placeOf(root, path.join(repo, 'src', 'rules.ts'), open);
  assert.equal(sibling.rel, 'sibling/src/rules.ts');
  assert.equal(sibling.outside, true);
  assert.equal(placeOf(root, path.join(repo, '.env'), open).skip, 'name', 'a secret by name in that repository');
  assert.equal(placeOf(root, path.join(outside, 'x.js'), open).skip, 'outside', 'not in any repository');
  assert.equal(placeOf(root, path.join(repo, 'src', 'rules.ts')).skip, 'outside', 'a repository in a temp folder (AI scratch) stays out');
  assert.equal(placeOf(root, path.join(repo, 'src', 'rules.ts'), { home: repo, temps: [] }).skip, 'outside', 'nor the home folder itself, when it is a repository');
  fs.mkdirSync(path.join(outside, '.claude', 'kit', '.git'), { recursive: true });
  fs.writeFileSync(path.join(outside, '.claude', 'kit', 'a.md'), 'a');
  assert.equal(placeOf(root, path.join(outside, '.claude', 'kit', 'a.md'), { home: outside, temps: [] }).skip, 'outside', 'nor a dot-folder in home');
  assert.equal(placeOf(root, '.env').skip, 'name');
  assert.equal(inside(root, path.join(repo, 'src', 'rules.ts')), null, 'inside() stays the folder only');

  // Secrets: a value written into the code is left out; a name alone is not.
  for (const text of ['const password = req.body.password;', 'const apiKey = process.env.API_KEY;', 'accessToken = await refresh();',
    'headers.Authorization = `Bearer ${token}`;', 'label: "Secret key"', 'if (!user.passwordHash) return;']) assert(!CREDENTIAL.test(text), text);
  for (const text of ['const api_key = "sk-live-abcdef123";', 'password: "hunter22"', '"client_secret": "a1b2c3d4e5"', 'API_KEY=abc123def456ghi789',
    'x = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"', '-----BEGIN RSA PRIVATE KEY-----', 'Authorization: Bearer abcdef1234567890xyz']) assert(CREDENTIAL.test(text), text);
  for (const file of ['src/id_map.js', 'src/secret.js']) assert(!BLOCKED.test(file), file);
  for (const file of ['config/secrets.json', 'secrets/a.js', '.ssh/id_ed25519', 'id_rsa.pub', '.git/config', 'app.db', '.env.local']) assert(BLOCKED.test(file), file);
  assert.deepEqual(locate('a\n  b\nc\n', '\nb\nc\n'), { first: 2, last: 3 }, 'indentation and blank edges do not matter');
  assert.equal(locate('a\nb', 'z'), null);

  // The request: the chat's Claude account, Haiku, no tools, no hooks, no session.
  const account = { id: 'work', dir: '/acc/work', isDefault: false, signedIn: true };
  const claude = commandFor('claude', { file: '/bin/claude', account, env: { PATH: '/bin', CLAUDE_CONFIG_DIR: '/old' }, cwd: '/tmp', platform: 'darwin' });
  assert.equal(claude.env.CLAUDE_CONFIG_DIR, '/acc/work');
  for (const flag of ['-p', '--no-session-persistence', '--safe-mode', '--strict-mcp-config']) assert(claude.args.includes(flag), flag);
  assert.equal(claude.args[claude.args.indexOf('--tools') + 1], '');
  assert.equal(claude.args[claude.args.indexOf('--model') + 1], 'haiku');
  assert.match(claude.args[claude.args.indexOf('--settings') + 1], /"disableAllHooks":true/u);
  const codex = commandFor('codex', { file: '/bin/codex', env: {}, cwd: '/tmp', platform: 'darwin' });
  assert(codex.args.includes('--ephemeral') && codex.args.includes('read-only'));
  assert.equal(answerOf('claude', JSON.stringify({ type: 'result', is_error: false, result: '{"items":[]}' })), '{"items":[]}');
  assert.equal(answerOf('codex', `${JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'hi' } })}\n`), 'hi');

  // explain(): reads the uncut tool inputs, leaves out what may not go, sends
  // one prompt, and keeps the answer for the same changes.
  const calls = {
    'u:0': { provider: 'claude', name: 'Edit', input: { file_path: path.join(root, 'src', 'pay.js'), old_string: '  return bill(order);', new_string: '  if (order.total <= 0) return null;\n  return bill(order);' } },
    'u:1': { provider: 'claude', name: 'Edit', input: { file_path: path.join(root, '.env'), old_string: 'A', new_string: 'B' } },
    'u:2': { provider: 'claude', name: 'Write', input: { file_path: path.join(root, 'src', 'cfg.js'), content: 'const api_key = "sk-live-abcdef123";' } },
    'u:3': { provider: 'claude', name: 'Write', input: { file_path: path.join(outside, 'x.js'), content: 'x' } },
    'u:4': { provider: 'claude', name: 'Edit', input: { file_path: path.join(repo, 'src', 'rules.ts'), old_string: 'export const limit = 2;', new_string: 'export const limit = 3;' } },
  };
  const runs = [];
  const run = (file, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    let prompt = '';
    child.stdin = { on() {}, end(text) { prompt = text; runs.push({ file, args, options, prompt });
      const result = JSON.stringify({ items: [{ n: 1, rule: '금액이 0원 이하인 주문은 결제하지 않는다', code: 'if (order.total <= 0) return null;', explain: '총액을 먼저 확인한다.', quote: '0원 이하 주문은 막았어요' },
        { n: 1, rule: '나머지 주문은 청구한다', code: 'not in the change', explain: '', quote: '없는 말' }] });
      setImmediate(() => { child.stdout.emit('data', JSON.stringify({ type: 'result', is_error: false, result })); child.emit('close', 0); }); } };
    child.kill = () => {}; child.exitCode = 0;
    return child;
  };
  const live = { id: 't1', creationId: 'c1', cwd: root };
  const policy = new ChatCodePolicy({
    manager: () => ({ get: async id => id === 't1' ? live : null }),
    conversation: () => ({ toolInput: async ({ rowId }) => calls[rowId] || null }),
    providers: { claude: { file: '/bin/claude' }, askable: acc => ({ claude: { file: '/bin/claude' }, env: { PATH: '/bin' }, acc }) },
    accounts: { get: async id => id === 'work' ? account : null },
    run, tmp: os.tmpdir(), places: open, cacheFile: path.join(root, 'policy-cache.json'),
  });
  const ask = { id: 't1', creationId: 'c1', rowIds: ['u:0', 'u:1', 'u:2'], reply: '결제 전에 0원 이하 주문은 막았어요.', account: 'work', locale: 'ko' };
  const first = await policy.explain(ask);
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.items.length, 2, 'one change, two rules');
  assert.equal(first.items[0].after, '  if (order.total <= 0) return null;', 'a rule points at its own lines');
  assert.equal(first.items[1].after, '  if (order.total <= 0) return null;\n  return bill(order);', 'lines the change lacks: the whole change');
  assert.equal(first.items[1].quote, '', 'words not in the reply are not marked');
  assert.equal(first.left, 2, 'the secret file and the credential stay out');
  assert.deepEqual(first.skipped.map(item => item.why), ['name', 'secret'], 'each left-out change says why');
  assert.equal(first.skipped[1].file, 'src/cfg.js');
  assert.equal(first.items[0].file, 'src/pay.js');
  assert.equal(first.items[0].rule, '금액이 0원 이하인 주문은 결제하지 않는다');
  assert.equal(first.items[0].quote, '0원 이하 주문은 막았어요');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].options.env.CLAUDE_CONFIG_DIR, '/acc/work', 'the chat\'s own account');
  assert.equal(runs[0].options.cwd, os.tmpdir(), 'run outside the project');
  assert(!runs[0].prompt.includes('TOKEN') && !runs[0].prompt.includes('sk-live'), 'nothing secret in the prompt');
  assert.match(runs[0].prompt, /Write "rule" and "explain" in Korean/u);
  const again = await policy.explain(ask);
  assert.equal(again.cached, true);
  assert.equal(runs.length, 1, 'the same changes are not asked twice');
  // After a restart the links come back from the saved explanations, without asking again.
  const restarted = new ChatCodePolicy({ manager: () => ({ get: async id => id === 't1' ? live : null }),
    conversation: () => ({ toolInput: async ({ rowId }) => calls[rowId] || null }), providers: {}, accounts: { get: async () => account },
    run, tmp: os.tmpdir(), places: open, cacheFile: path.join(root, 'policy-cache.json') });
  const reopened = await restarted.explain(ask);
  assert.equal(reopened.cached, true, JSON.stringify(reopened).slice(0, 200));
  assert.deepEqual(reopened.items.map(item => item.quote), first.items.map(item => item.quote));
  assert.equal(runs.length, 1, 'a saved explanation is not asked again');
  // Owner-only where the file system has POSIX modes (not on Windows).
  if (process.platform !== 'win32') assert.equal((fs.statSync(path.join(root, 'policy-cache.json')).mode & 0o777).toString(8), '600');
  assert.equal((await policy.explain({ ...ask, creationId: 'other' })).reason, 'session');
  const none = await policy.explain({ ...ask, rowIds: ['u:1', 'u:3'] });
  assert.equal(none.reason, 'hidden');
  assert.deepEqual(none.skipped.map(item => item.why), ['name', 'outside']);
  const fromRepo = await policy.explain({ ...ask, rowIds: ['u:4'], reply: 'other' });
  assert.equal(fromRepo.ok, true, JSON.stringify(fromRepo));
  assert.equal(fromRepo.items[0].label, 'sibling/src/rules.ts');
  assert.equal(fromRepo.items[0].file, fs.realpathSync(path.join(repo, 'src', 'rules.ts')), 'given back to lines() as the real path');
  const repoLines = await policy.lines({ id: 't1', creationId: 'c1', file: fromRepo.items[0].file, after: 'export const limit = 3;' });
  assert.equal(repoLines.status, 'same');
  assert.equal(repoLines.file, 'sibling/src/rules.ts');
  assert.equal((await policy.explain({ ...ask, rowIds: ['nope'] })).reason, 'nothing');
  assert.equal((await policy.explain({ ...ask, rowIds: ['u:0'], reply: 'other', account: 'gone' })).reason, 'account');

  // lines(): read fresh, with the changed lines marked.
  const shown = await policy.lines({ id: 't1', creationId: 'c1', file: 'src/pay.js', after: first.items[0].after });
  assert.equal(shown.status, 'same');
  assert.deepEqual([shown.first, shown.last], [2, 2]);
  assert.deepEqual(shown.lines.filter(line => line.hit).map(line => line.n), [2]);
  fs.writeFileSync(path.join(root, 'src', 'pay.js'), 'function charge() {}\n');
  assert.equal((await policy.lines({ id: 't1', creationId: 'c1', file: 'src/pay.js', after: first.items[0].after })).status, 'changed');
  assert.equal((await policy.lines({ id: 't1', creationId: 'c1', file: 'gone.js', after: 'x' })).status, 'missing');
  assert.equal((await policy.lines({ id: 't1', creationId: 'c1', file: '.env', after: 'x' })).status, 'hidden');
  assert.equal((await policy.lines({ id: 't1', creationId: 'c1', file: 'linked/x.js', after: 'x' })).status, 'hidden');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true });
  console.log('chat code policy: OK');
})().catch(error => { console.error(error); process.exit(1); });
