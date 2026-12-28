'use strict';
// The colour themes (renderer/color-themes.js): the data is whole, the published colours reach the
// terminal unchanged, and every word can be read (4.5:1) on every surface: in both modes, on plain
// pages and on glass, for every place of the transparency slider, over a white and a black desktop.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const themes = require('../../renderer/color-themes');
const root = path.resolve(__dirname, '../..');
const glass = fs.readFileSync(path.join(root, 'renderer/glass.css'), 'utf8').replace(/\r\n/gu, '\n').replace(/\/\*[\s\S]*?\*\//gu, '');
const MODES = ['dark', 'light'], WORDS = ['text', 'muted', 'faint', 'accent', 'good', 'warn', 'danger'], ENOUGH = 4.5;
const least = (word, surfaces) => Math.min(...surfaces.map(surface => themes.contrast(word, surface)));

assert.deepEqual([...themes.IDS], ['default', 'catppuccin', 'tokyo-night', 'gruvbox', 'rose-pine', 'nord']);
for (const mode of MODES) assert.deepEqual([themes.tokens('default', mode), themes.terminal('default', mode)], [null, null], "the app's own colours stay in its own style sheets");
for (const value of ['solarized', '', undefined, null, 'constructor', '__proto__', 'toString']) assert.equal(themes.valid(value), 'default');

// Where the colours come from, and that their licence was looked at, stands beside them.
const source = fs.readFileSync(path.join(root, 'renderer/color-themes.js'), 'utf8');
for (const id of themes.IDS.slice(1)) assert(new RegExp(`//   ${themes.name(id)} +(?:MIT|MIT/X11|Apache-2\\.0) +https://github\\.com/`, 'u').test(source), `${id}: licence and source`);

// A few published values, read from the projects themselves, as a guard against a slip.
const known = { 'catppuccin dark': ['#1e1e2e', '#cdd6f4', '#f5e0dc', '#f38ba8'], 'catppuccin light': ['#eff1f5', '#4c4f69', '#dc8a78', '#d20f39'], 'tokyo-night dark': ['#1a1b26', '#c0caf5', '#c0caf5', '#f7768e'],
  'gruvbox dark': ['#282828', '#ebdbb2', '#ebdbb2', '#cc241d'], 'rose-pine dark': ['#191724', '#e0def4', '#e0def4', '#eb6f92'], 'nord dark': ['#2e3440', '#d8dee9', '#d8dee9', '#bf616a'] };
for (const [name, colors] of Object.entries(known)) { const it = themes.terminal(...name.split(' ')); assert.deepEqual([it.background, it.foreground, it.cursor, it.red], colors, name); }

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const FIELDS = ['background', 'foreground', 'cursor', 'cursorAccent', 'selectionBackground', 'selectionForeground', ...ANSI, ...ANSI.map(name => `bright${name[0].toUpperCase()}${name.slice(1)}`)];
for (const id of themes.IDS.slice(1)) {
  assert(themes.name(id), `${id} has a name`);
  for (const mode of MODES) {
    const name = `${id}, ${mode}`, terminal = themes.terminal(id, mode), tokens = themes.tokens(id, mode);
    assert.deepEqual(Object.keys(terminal).sort(), [...FIELDS].sort(), `${name}: every colour of a terminal`);
    for (const [key, value] of [...Object.entries(terminal), ...Object.entries(tokens).filter(([key]) => !['glass-room', 'glass-terminal'].includes(key))]) assert.match(value, /^#[0-9a-f]{6}$/u, `${name}: ${key}`);
    assert.equal(tokens.terminal, terminal.background);
    assert.equal(themes.contrast(tokens.bg, '#ffffff') > themes.contrast(tokens.bg, '#000000'), mode === 'dark', `${name} is ${mode}`);
    assert(themes.contrast(terminal.foreground, terminal.background) >= ENOUGH, `${name}: terminal text`);
    assert(themes.contrast(terminal.selectionForeground, terminal.selectionBackground) >= 3, `${name}: selected text`); // published as it is, a passing state
    const plain = ['bg', 'side', 'raised', 'wash', 'chosen'].map(key => tokens[key]);
    for (const word of WORDS) assert(least(tokens[word], plain) >= ENOUGH, `${name}: ${word} on a plain page ${least(tokens[word], plain)}`);
    assert(themes.contrast(tokens['on-accent'], tokens.accent) >= ENOUGH, `${name}: a word on the accent`);
    const card = themes.card(id, mode);
    assert(themes.contrast(card.text, card.bg) >= ENOUGH && card.dots.length === 4, `${name}: its card in Settings`);
  }
}
for (const mode of MODES) assert(themes.contrast(themes.card('default', mode).text, themes.card('default', mode).bg) >= ENOUGH);

// How much of the desktop comes through each surface, worked out from glass.css itself.
function block(head) { const at = glass.indexOf(`${head} {`); assert(at >= 0, head); return Object.fromEntries([...glass.slice(at, glass.indexOf('\n}', at)).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu)].map(match => [match[1], match[2].trim()])); }
const base = block(':root[data-look="glass"]'), bright = { ...base, ...block(':root[data-look="glass"][data-theme="light"]') };
function amount(vars, name, clear) {
  let text = `var(${name})`;
  for (let step = 0; text.includes('var(') && step < 20; step += 1) text = text.replace(/var\((--[\w-]+)(?:, ([\d.]+))?\)/gu, (_all, key, other) => `(${key === '--lg-clear' ? clear : vars[key] ?? other})`);
  assert.match(text, /^(?:[\d\s.+\-*/(),]|calc|min|max)+$/u, `${name}: ${text}`);
  return Function(`return ${text.replace(/calc/gu, '').replace(/min|max/gu, name => `Math.${name}`)}`)();
}
const STEPS = Array.from({ length: 101 }, (_, step) => step / 100);
function check(name, vars, words, bg, mode) {
  const room = amount(vars, '--lg-room', 1);
  let last = -1;
  for (const clear of STEPS) {
    const page = amount(vars, '--lg-page-clear', clear), sheet = page * (1 - amount(vars, '--lg-sheet', clear)), read = page * amount(vars, '--lg-read-clear', clear);
    assert(page >= last && page <= 1, `${name}: more of the slider is never less of the desktop`); last = page;
    assert(sheet <= room + 1e-9 && read <= room + 1e-9, `${name}: at ${clear} a surface with words lets ${sheet}, ${read} through; ${room} is the most`);
    const surfaces = themes.glassSurfaces(bg, mode, sheet);
    for (const [word, value] of Object.entries(words)) assert(least(value, word === 'text' ? [...surfaces.plain, ...surfaces.chosen] : surfaces.plain) >= ENOUGH, `${name}: ${word} on glass at ${clear}: ${least(value, surfaces.plain)}`);
  }
  assert.equal(amount(vars, '--lg-page-clear', 0), 0, `${name}: at 0 nothing comes through`);
}
for (const mode of MODES) {
  const vars = mode === 'dark' ? base : bright, long = value => (/^#[0-9a-f]{3}$/u.test(value) ? `#${[...value.slice(1)].map(char => char + char).join('')}` : value);
  check(`own colours, ${mode}`, vars, Object.fromEntries(WORDS.map(word => [word, long(vars[`--lg-${word}`])])), vars['--lg-base'], mode);
  for (const id of themes.IDS.slice(1)) { const tokens = themes.tokens(id, mode); check(`${id}, ${mode}`, { ...vars, '--lg-room': tokens['glass-room'] }, Object.fromEntries(WORDS.map(word => [word, tokens[`glass-${word}`]])), tokens.bg, mode); }
}
// The terminal keeps its colours: little comes through it even at the end of the slider.
for (const vars of [base, bright]) assert(amount(vars, '--lg-terminal-clear', 1) <= .25 && amount(vars, '--lg-terminal-clear', 0) === 0);

// And what little comes through leaves its text readable, over a white and a black desktop.
for (const id of themes.IDS.slice(1)) for (const mode of MODES) {
  const { background, foreground } = themes.terminal(id, mode), clear = amount({ ...(mode === 'dark' ? base : bright), '--lg-terminal-room': themes.tokens(id, mode)['glass-terminal'] }, '--lg-terminal-clear', 1);
  const surfaces = themes.glassSurfaces(background, mode, clear).plain.slice(0, 2); // the two desktops through the tint alone
  assert(least(foreground, surfaces) >= ENOUGH, `${id}, ${mode}: terminal text at the end of the slider ${least(foreground, surfaces)}`);
}
// The glass below the terminal is a rule of glass; a theme's rule must not outweigh it.
assert(!/:is\([^)]*\.wb-terminal-mount > /u.test(fs.readFileSync(path.join(root, 'renderer/styles-color-themes.css'), 'utf8')));

// The style sheet of the themes is only for a page that asks for one, and says everything twice: dark, light.
const rules = themes.css().split('\n');
assert.equal(rules.length, (themes.IDS.length - 1) * 2);
for (const rule of rules) assert.match(rule, /^:root\[data-colors="[a-z-]+"\](?:\[data-theme="light"\])?\{(?:--ct-[a-z-]+:[#\w.]+;?)+\}$/u);
const given = new Set([...themes.css().matchAll(/--ct-[a-z-]+/gu)].map(match => match[0]));
for (const file of ['styles-color-themes.css', 'glass.css', 'styles-workspace-glass.css', 'styles-workspace-settings.css', 'tray-popover.css', 'attention-popup.css']) for (const [, name] of fs.readFileSync(path.join(root, 'renderer', file), 'utf8').matchAll(/var\((--ct-[\w-]+)/gu)) assert(given.has(name), `${file} uses ${name}, which no theme has`);
