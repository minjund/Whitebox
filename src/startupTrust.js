'use strict';

// A Claude or Codex that just started in a panel's own folder asks whether to
// trust that folder before anything else. The person chose the folder when they
// made the panel, so Whitebox answers "trust" for them (2026-12-22): a session
// made from the phone otherwise stopped there. Only that one question, only for
// the panel's own folder (the AI process's working directory, not the screen's
// words), never a broader one (a home folder), and only once per AI process.
const fs = require('fs');
const { execFile } = require('child_process');
const { detectChatPrompt, stripTerminalControls } = require('../renderer/terminal-prompt');

// How long after the AI process started its trust question is answered.
const START_TRUST_MS = 3 * 60_000;

const tailLines = text => stripTerminalControls(String(text || '')).split('\n').map(line => line.replace(/\s+$/u, '')).filter(line => line.trim()).slice(-40);

// What to press for the trust question on this screen, or null.
// Claude: a menu ("Trust this folder?" / "Trust this repository?"), "No, exit"
// marked first: arrows to "Yes, I trust this folder|repository", then Enter.
// Codex: "Trust this folder? Codex can read…" with "› 1. Trust and continue"
// marked: Enter.
function startupTrust(text, provider) {
  if (provider === 'claude') {
    const prompt = detectChatPrompt(text);
    if (prompt?.kind !== 'menu' || !/\bTrust this (?:folder|repository)\?/u.test(prompt.question)) return null;
    const yes = prompt.choices.find(choice => /^Yes, I trust this (?:folder|repository)$/u.test(choice.label));
    if (!yes || !prompt.choices.some(choice => /^No, exit$/u.test(choice.label))) return null;
    return { kind: 'menu', fingerprint: prompt.fingerprint, choiceId: yes.id, steps: yes.steps };
  }
  if (provider === 'codex') {
    const tail = tailLines(text);
    const asked = tail.findLastIndex(line => /Trust this folder\? Codex can read/u.test(line));
    if (asked < 0) return null;
    const rows = tail.slice(asked + 1);
    if (rows.some(line => /Open restricted|Open existing task/u.test(line))) return null;
    if (!rows.some(line => /^\s*›\s*(?:1\.\s*)?Trust and continue\s*$/u.test(line))) return null;
    return { kind: 'enter' };
  }
  return null;
}

// The working directory of a running process ('' when it cannot be read).
function processCwd(pid, { platform = process.platform, run = execFile } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return Promise.resolve('');
  if (platform === 'linux') return fs.promises.readlink(`/proc/${pid}/cwd`).catch(() => '');
  if (platform !== 'darwin') return Promise.resolve('');
  return new Promise(resolve => run('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { timeout: 3000, maxBuffer: 64 * 1024 }, (error, stdout) => {
    if (error) return resolve('');
    resolve(String(stdout || '').split('\n').find(line => line.startsWith('n'))?.slice(1) || '');
  }));
}

function samePath(a, b) {
  if (!a || !b) return false;
  const real = value => { try { return fs.realpathSync.native(value); } catch { return ''; } };
  const left = real(a), right = real(b);
  return Boolean(left) && left === right;
}

module.exports = { START_TRUST_MS, startupTrust, processCwd, samePath };
