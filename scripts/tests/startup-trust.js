'use strict';
// The trust question a Claude or Codex asks when it starts in a folder (src/startupTrust.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startupTrust, processCwd, samePath } = require('../../src/startupTrust');

const rule = '─'.repeat(69);
// Claude 2.1.x, as drawn in a Whitebox terminal (2026-12-22).
const claudeScreen = title => [
  'ubion@mac whitebox-workspace % claude',
  rule,
  ` ${title}`,
  ' │ /Users/me/whitebox-workspace',
  ' Files here can run code without asking.',
  ' Learn more: https://code.claude.com/docs/en/permissions',
  ' ❯ No, exit',
  `   Yes, I trust ${title.replace(/^Trust /u, '').replace(/\?$/u, '').replace(/your /u, 'my ')}`,
  ' enter to confirm · esc to cancel',
].join('\n');

for (const title of ['Trust this folder?', 'Trust this repository?']) {
  const plan = startupTrust(claudeScreen(title), 'claude');
  assert.ok(plan, `${title} is answered`);
  assert.equal(plan.kind, 'menu');
  assert.equal(plan.steps, 1, 'one row down from "No, exit"');
  assert.equal(plan.choiceId, '2');
}
assert.equal(startupTrust(claudeScreen('Trust this repository and your home folder?'), 'claude'), null, 'a home folder is never trusted for the person');
assert.equal(startupTrust(claudeScreen('Trust this folder?'), 'codex'), null, 'a Claude screen is not a Codex answer');
assert.equal(startupTrust([rule, ' Do you want to proceed?', ' ❯ No', '   Yes', ' enter to confirm · esc to cancel'].join('\n'), 'claude'), null, 'any other menu is left to the person');

// Codex 0.160 (codex-rs/tui/src/onboarding/trust_directory.rs).
const codexScreen = (first, marked = true) => [
  '  Trust this folder? Codex can read, edit, and run files here, subject to',
  '  your permission settings. Folder settings can run code automatically,',
  '  even without a model request. Continue only if you trust these files.',
  '  Your trust decision will be saved.',
  '',
  `${marked ? '›' : ' '} 1. ${first}`,
  '  2. Quit',
  '',
  '  Press enter to continue',
].join('\n');
assert.deepEqual(startupTrust(codexScreen('Trust and continue'), 'codex'), { kind: 'enter' });
assert.equal(startupTrust(codexScreen('Trust and continue', false), 'codex'), null, 'Enter only while "Trust and continue" is the marked row');
assert.equal(startupTrust(codexScreen('Open restricted'), 'codex'), null, 'the restricted variant is not a trust question');
assert.equal(startupTrust('ubion@mac % codex\n› Ask Codex to do anything', 'codex'), null);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-trust-'));
  assert.ok(samePath(dir, fs.realpathSync(dir)), 'a folder and its real path are the same folder');
  assert.ok(!samePath(dir, path.dirname(dir)), 'a parent is not the folder');
  assert.ok(!samePath('', dir));
  if (process.platform === 'darwin' || process.platform === 'linux') {
    assert.ok(samePath(await processCwd(process.pid), process.cwd()), 'the working directory of a live process');
  }
  assert.equal(await processCwd(0), '');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS startup trust: Claude folder/repository menu, Codex trust row, home folder and other menus left alone, process folder');
})().catch(error => { console.error(error); process.exit(1); });
