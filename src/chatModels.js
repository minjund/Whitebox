'use strict';
// The models Claude Code offers this account, by the names its own /model menu
// shows ("Opus 5.6"), and which one it recommends. Claude answers an SDK
// "initialize" request with them: no message is sent, no hook or MCP server is
// started and no session is kept.
const os = require('os');
const { spawn } = require('child_process');
const { claudeModelLabel } = require('./terminalConversation');
const { EARLIER_MODELS, earlierModelSettings } = require('./claudeEarlierModels');

const TIMEOUT_MS = 8_000, MAX_OUTPUT = 1024 * 1024;
const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--settings'];
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:/[\]-]{0,127}$/u;
const words = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/gu, ' ').trim().slice(0, 80) : '';

// [{ id, label, row, efforts }]: `row` is the row's name in the /model menu.
// The entry `default` is the one Claude uses when nothing else is chosen. The ones
// Whitebox added itself (`added`) are `earlier`, with the level they start with.
function modelsFrom(list, added = false) {
  return (Array.isArray(list) ? list : []).slice(0, 60).filter(item => ID.test(item?.value || '') && words(item.displayName)).map(item => {
    const row = words(item.displayName), name = words(words(item.description).split(' · ')[0]);
    return { id: item.value, label: /^[A-Z][a-z]+ \d/u.test(name) ? name : claudeModelLabel(words(item.resolvedModel)) || row, row,
      ...(added && Object.hasOwn(EARLIER_MODELS, item.value) ? { earlier: true, usual: EARLIER_MODELS[item.value] } : {}),
      ...(Array.isArray(item.supportedEffortLevels) ? { efforts: item.supportedEffortLevels.filter(level => typeof level === 'string' && /^[a-z]{1,16}$/u.test(level)) } : item.supportsEffort === false ? { efforts: [] } : {}) };
  });
}

// What Claude answers to "initialize", or null. `args`: more flags, such as the
// conversation it is to read (src/claudeAccountSwitch.js). `wrapped`: `file` is a
// command of the person's own that runs Claude (src/claudeWrappers.js).
function askClaude(file, env = process.env, { args = [], cwd = os.tmpdir(), settings = {}, timeoutMs = TIMEOUT_MS, run = spawn, wrapped = false } = {}) {
  return new Promise(resolve => {
    const group = wrapped && process.platform !== 'win32';
    let child, output = '', settled = false;
    const finish = value => {
      if (settled) return; settled = true; clearTimeout(timer);
      // A wrapper may wait for a Claude of its own below it: both end.
      try { if (group) process.kill(-child.pid, 'SIGKILL'); else child?.kill('SIGKILL'); } catch { /* Already gone. */ }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try { child = run(file, [...ARGS, JSON.stringify({ disableAllHooks: true, ...settings }), ...args], { cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, ...(group ? { detached: true } : {}) }); } catch { finish(null); return; }
    child.once('error', () => finish(null));
    child.once('close', () => finish(null));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > MAX_OUTPUT) { finish(null); return; }
      const lines = output.split('\n'); output = lines.pop();
      for (const line of lines) {
        if (!line.includes('"control_response"')) continue;
        try { finish(JSON.parse(line).response?.response || null); } catch { finish(null); }
        return;
      }
    });
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'whitebox-models', request: { subtype: 'initialize' } })}\n`);
  });
}
// [] when Claude did not answer.
async function claudeModels(file, env = process.env, options = {}) {
  const settings = earlierModelSettings(env);
  return modelsFrom((await askClaude(file, env, { ...options, settings }))?.models, Boolean(settings.modelPicker));
}

module.exports = { askClaude, claudeModels, modelsFrom };
