'use strict';

// Codex 0.160 "code mode" runs its tools from one JavaScript cell, the custom
// tool `exec`: `text(await tools.exec_command({cmd:"npm test"}))`, several
// calls inside Promise.all, or `tools.apply_patch("*** Begin Patch…")`. The
// chat lists the calls a cell makes, each shaped like the function_call row
// older Codex writes for that tool (`exec_command` with {"cmd": …},
// `apply_patch` with the patch text), so one renderer path describes both.
// The script's own code is shown only when no call can be read from it.
const { detach } = require('../detachedString');

const MAX_SCRIPT = 200_000;
const MAX_CALLS = 32;
const CLOSE = { '(': ')', '[': ']', '{': '}' };
const PATCH_FILE = /^\*\*\* (?:Update|Add|Delete) File: .+$/gmu;

// Index just past the string literal that opens at `start`, or -1.
function stringEnd(source, start) {
  const quote = source[start];
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') { index++; continue; }
    if (char === quote) return index + 1;
    if (quote !== '`' && char === '\n') return -1;
  }
  return -1;
}

// Index just past a comment that starts at `start`, or `start` when none does.
function commentEnd(source, start) {
  if (source[start] !== '/') return start;
  if (source[start + 1] === '/') { const end = source.indexOf('\n', start); return end < 0 ? source.length : end; }
  if (source[start + 1] === '*') { const end = source.indexOf('*/', start + 2); return end < 0 ? source.length : end + 2; }
  return start;
}

// Index of the bracket closing the one at `start`; strings and comments are skipped.
function closingIndex(source, start) {
  const stack = [];
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      const end = stringEnd(source, index);
      if (end < 0) return -1;
      index = end - 1;
      continue;
    }
    const skipped = commentEnd(source, index);
    if (skipped !== index) { index = skipped - 1; continue; }
    if (CLOSE[char]) stack.push(CLOSE[char]);
    else if (char === ')' || char === ']' || char === '}') {
      if (stack.pop() !== char) return -1;
      if (!stack.length) return index;
    }
  }
  return -1;
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };
// The value of a quoted literal, or null for a template with `${}` parts.
function literalValue(text) {
  if (text[0] === '"') { try { return JSON.parse(text); } catch { /* JavaScript-only escapes below */ } }
  const body = text.slice(1, -1);
  if (text[0] === '`' && body.includes('${')) return null;
  return body.replace(/\\(u\{[0-9a-fA-F]{1,6}\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/gu, (_, code) => {
    if (/^[ux]/u.test(code) && code.length > 1) {
      const point = parseInt(code.replace(/^u\{?|^x|\}$/gu, ''), 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : '';
    }
    return Object.hasOwn(ESCAPES, code) ? ESCAPES[code] : code;
  });
}

// Index just past the value that starts at `start` (up to a top-level comma).
function valueEnd(source, start) {
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === ',') return index;
    if (char === '"' || char === "'" || char === '`') {
      const end = stringEnd(source, index);
      if (end < 0) return source.length;
      index = end - 1;
    } else if (CLOSE[char]) {
      const end = closingIndex(source, index);
      if (end < 0) return source.length;
      index = end;
    }
  }
  return source.length;
}

// The plain literal properties of an object literal's body, e.g.
// `cmd:"npm test","yield_time_ms":1000`. Values that are expressions
// (variables, calls, nested objects) are left out.
function literalProperties(body) {
  const properties = {};
  let index = 0;
  while (index < body.length) {
    while (index < body.length && /[\s,]/u.test(body[index])) index++;
    if (index >= body.length) break;
    let key = '';
    if (body[index] === '"' || body[index] === "'") {
      const end = stringEnd(body, index);
      if (end < 0) break;
      key = literalValue(body.slice(index, end));
      index = end;
    } else {
      const name = body.slice(index).match(/^[A-Za-z_$][\w$]*/u)?.[0];
      if (!name) { index = valueEnd(body, index); continue; }
      key = name;
      index += name.length;
    }
    while (/\s/u.test(body[index] || '')) index++;
    if (body[index] !== ':') { index = valueEnd(body, index); continue; }
    index++;
    while (/\s/u.test(body[index] || '')) index++;
    const end = valueEnd(body, index);
    const raw = body.slice(index, end).trim();
    index = end;
    let value;
    if (/^(["'`])[\s\S]*\1$/u.test(raw) && stringEnd(raw, 0) === raw.length) value = literalValue(raw);
    else if (/^-?\d+(?:\.\d+)?$/u.test(raw)) value = Number(raw);
    else if (raw === 'true' || raw === 'false') value = raw === 'true';
    if (value !== undefined && value !== null && typeof key === 'string' && key) properties[key] = value;
  }
  return properties;
}

// One call's row: its tool name and the text an older direct call records.
function describeCall(name, args) {
  const first = args.trimStart();
  let text = null;
  let properties = {};
  if (/^["'`]/u.test(first)) {
    const end = stringEnd(first, 0);
    if (end > 0) text = literalValue(first.slice(0, end));
  } else if (first[0] === '{') {
    const end = closingIndex(first, 0);
    properties = literalProperties(first.slice(1, end < 0 ? first.length : end));
  }
  if (name === 'apply_patch') {
    const patch = text ?? properties.input ?? properties.patch;
    return { name, text: typeof patch === 'string' ? patch : '' };
  }
  if (name === 'exec_command') {
    const command = properties.cmd ?? properties.command;
    if (typeof command === 'string' && command.trim()) {
      const workdir = typeof properties.workdir === 'string' ? { workdir: properties.workdir } : {};
      return { name, text: JSON.stringify({ cmd: command, ...workdir }) };
    }
    // The command is built at run time; the call itself is all there is to show.
    return { name, text: `tools.${name}(${args})` };
  }
  if (Object.keys(properties).length) return { name, text: JSON.stringify(properties) };
  return { name, text: typeof text === 'string' ? JSON.stringify({ input: text }) : '' };
}

// The `tools.*` calls a code-mode script makes, in order. Strings and
// comments are skipped, so a patch or command mentioning `tools.x(` is not a
// call; a call nested in another call's arguments is not listed twice.
function codeModeCalls(script) {
  const source = String(script || '').slice(0, MAX_SCRIPT);
  const calls = [];
  for (let index = 0; index < source.length && calls.length < MAX_CALLS; index++) {
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      const end = stringEnd(source, index);
      if (end < 0) break;
      index = end - 1;
      continue;
    }
    const skipped = commentEnd(source, index);
    if (skipped !== index) { index = skipped - 1; continue; }
    if (char !== 't' || /[\w$.]/u.test(source[index - 1] || '')) continue;
    const match = source.slice(index, index + 200).match(/^tools\.([A-Za-z_$][\w$]*)\s*\(/u);
    if (!match) continue;
    const open = index + match[0].length - 1;
    const close = closingIndex(source, open);
    const call = describeCall(match[1], source.slice(open + 1, close < 0 ? source.length : close));
    calls.push({ name: detach(call.name), text: detach(call.text) });
    if (close < 0) break;
    index = close;
  }
  return calls;
}

// Tool text cut to `limit` characters. A patch keeps every file line past the
// cut, so the chat can still name each file it edits.
function clipToolText(text, limit, suffix = '') {
  const value = String(text || '');
  if (value.length <= limit) return value;
  const later = value.slice(limit).match(PATCH_FILE) || [];
  return detach(`${value.slice(0, limit)}${suffix}${later.length ? `\n${later.slice(0, 50).join('\n')}` : ''}`);
}

module.exports = { codeModeCalls, clipToolText };
