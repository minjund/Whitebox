'use strict';
// An installed app has only bin/ and node-pty outside its archive, and its
// launchers run from there. Here bin/ is copied to an empty folder and really run,
// with stand-ins for claude and codex.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { builtinModules } = require('node:module');
const { spawnSync } = require('node:child_process');

const BIN = path.join(__dirname, '../../bin');
// Opening the desktop app from a source checkout; an installed launcher returns before it.
const SOURCE_ONLY = new Set(['whitebox.js electron']);

function registerLauncherAloneTests({ test }) {
  const scenario = (name, action) => test(`launcher alone: ${name}`, async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "whitebox it's alone-")));
    try { fs.cpSync(BIN, path.join(root, 'app/bin'), { recursive: true }); await action(root, path.join(root, 'app/bin')); }
    finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  scenario('no file in bin/ requires anything beside it, now or later', async (_root, bin) => {
    for (const name of fs.readdirSync(BIN).filter(item => /\.[cm]?js$/u.test(item))) {
      const text = fs.readFileSync(path.join(BIN, name), 'utf8');
      for (const [call, , wanted] of text.matchAll(/\b(?:require(?:\.resolve)?|import)\(\s*(?:(['"`])([^'"`]*)\1)?/gu)) {
        assert.ok(wanted, `${name}: ${call} does not say which module`);
        if (builtinModules.includes(wanted.replace(/^node:/u, '')) || wanted === 'node-pty' || SOURCE_ONLY.has(`${name} ${wanted}`)) continue;
        assert.ok(/^\.\//u.test(wanted), `${name}: ${wanted} is not in bin/`);
        assert.ok(require.resolve(path.join(bin, wanted)).startsWith(bin + path.sep), `${name}: ${wanted}`);
      }
    }
  });

  scenario('the claude and codex launchers start the real CLI', async (root, bin) => {
    const script = path.join(bin, 'panel-provider.js'), env = { ...process.env, HOME: root, USERPROFILE: root, WHITEBOX_PANEL_DIRECTORY: path.join(root, 'panel') };
    delete env.WHITEBOX_PANEL_BRIDGE_ACTIVE; delete env.CLAUDE_CONFIG_DIR;
    const node = (code, ...args) => spawnSync(process.execPath, ['-e', code, script, ...args], { cwd: root, encoding: 'utf8', timeout: 30_000, env });
    // What it starts Claude with inside a live panel, on every system.
    const inside = node(`const { EventEmitter } = require('events'), provider = require(process.argv[1]);
      require('fs').mkdirSync(process.env.WHITEBOX_PANEL_DIRECTORY);
      const cli = require('path').join(process.cwd(), 'real'); require('fs').mkdirSync(cli); require('fs').writeFileSync(require('path').join(cli, 'claude'), 'x', { mode: 0o755 });
      provider.main('claude', ['--model', 'opus'], { env: { PATH: cli }, control: async () => ({ surface_id: 'terminal:test' }), spawn: (_file, args) => { console.log(JSON.stringify(args)); return new EventEmitter(); } });`);
    assert.equal(inside.status, 0, inside.stderr);
    const args = JSON.parse(inside.stdout);
    assert.ok(JSON.parse(args[args.indexOf('--settings') + 1]).modelPicker.options.length > 0, 'with the earlier models');
    if (process.platform === 'win32') return; // No launcher is installed there.
    const shims = path.join(root, 'shims'), real = path.join(root, 'clis'); fs.mkdirSync(real);
    for (const name of ['claude', 'codex']) fs.writeFileSync(path.join(real, name), `#!/bin/sh\necho "real ${name} $*"\n`, { mode: 0o755 });
    const installed = node('require(process.argv[1]).install({ directory: process.argv[2], script: process.argv[1] })', shims);
    assert.equal(installed.status, 0, installed.stderr);
    for (const name of ['claude', 'codex']) {
      const ran = spawnSync(path.join(shims, name), ['--version'], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...env, PATH: `${shims}:${real}:${env.PATH}` } });
      assert.deepEqual([ran.status, ran.stdout, ran.stderr], [0, `real ${name} --version\n`, '']);
    }
  });

  scenario('whitebox answers its help and version', async (root, bin) => {
    const run = word => spawnSync(process.execPath, [path.join(bin, 'whitebox.js'), word], { cwd: root, encoding: 'utf8', timeout: 30_000 });
    assert.equal(run('help').status, 0);
    // Beside the archive of an installed app; a folder stands in for it.
    fs.renameSync(path.join(root, 'app'), path.join(root, 'app.asar.unpacked')); fs.mkdirSync(path.join(root, 'app.asar'));
    fs.writeFileSync(path.join(root, 'app.asar/package.json'), '{"version":"9.8.7"}');
    const version = spawnSync(process.execPath, [path.join(root, 'app.asar.unpacked/bin/whitebox.js'), 'version'], { cwd: root, encoding: 'utf8', timeout: 30_000 });
    assert.deepEqual([version.status, version.stdout], [0, '9.8.7\n'], version.stderr);
  });
}

module.exports = { registerLauncherAloneTests };
