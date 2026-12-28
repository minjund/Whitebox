'use strict';
// The look of the app (renderer/look.js), classic or Liquid Glass: the choice itself, and
// what keeps the classic look as it was: no rule of the glass look can match without it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, 'renderer', file), 'utf8').replace(/\r\n/gu, '\n');
const KEY = 'whitebox:look:v1';

// One window's page with the two real scripts. `disk` is the storage the windows share.
function open(disk = new Map(), { locked = false } = {}) {
  const listeners = new Map(), dataset = {}, chosen = [], reported = [];
  const window = {
    addEventListener: (type, listener) => listeners.set(type, [...(listeners.get(type) || []), listener]),
    dispatchEvent: event => { if (event.type === 'whitebox:look-chosen') chosen.push(event.detail.look); (listeners.get(event.type) || []).forEach(listener => listener(event)); return true; },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    WhiteboxRendererUtils: { reportRecoverableError: name => reported.push(name) },
  };
  const localStorage = {
    getItem: key => { if (locked) throw new Error('no storage'); return disk.get(key) ?? null; },
    setItem: (key, value) => { if (locked) throw new Error('no storage'); disk.set(key, String(value)); },
  };
  const document = { documentElement: { dataset, offsetHeight: 0 }, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, readyState: 'loading' };
  const context = vm.createContext({ window, document, localStorage, setTimeout, CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } } });
  for (const file of ['look.js', 'theme.js']) vm.runInContext(read(file), context, { filename: file });
  return { look: window.WhiteboxLook, theme: window.WhiteboxTheme, dataset, chosen, reported, hear: key => window.dispatchEvent({ type: 'storage', key }) };
}

// First start: classic, with nothing on the page for a glass rule to match.
{
  const disk = new Map(), page = open(disk);
  assert.equal(page.look.getLook(), 'classic', 'the look is classic until the person chooses');
  assert(!('look' in page.dataset), 'the classic look leaves the page unmarked');
  assert(!disk.has(KEY), 'looking does not save a choice');
}

// Chosen, saved, and there again before anything is drawn at the next start.
{
  const disk = new Map(), page = open(disk);
  assert.equal(page.look.setLook('glass'), true);
  assert.equal(page.dataset.look, 'glass');
  assert.equal(disk.get(KEY), 'glass', 'the choice is saved');
  assert.deepEqual(page.chosen, ['glass'], 'Settings hears the choice');
  assert(!('themeSwitching' in page.dataset), 'the one-step colour change is over at once');
  const next = open(disk);
  assert.equal(next.look.getLook(), 'glass', 'the choice is restored');
  assert.equal(next.dataset.look, 'glass');
  assert.equal(next.look.setLook('classic'), true);
  assert(!('look' in next.dataset), 'classic again leaves no mark');
  assert.equal(open(disk).look.getLook(), 'classic');
}

// A value nobody could choose: ignored when saved, refused when set.
for (const saved of ['neon', '', 'GLASS', 'null']) assert.equal(open(new Map([[KEY, saved]])).look.getLook(), 'classic', `"${saved}" is not a look`);
{
  const disk = new Map([[KEY, 'glass']]), page = open(disk);
  for (const value of ['neon', '', null, undefined, 1]) assert.equal(page.look.setLook(value), false);
  assert.equal(page.dataset.look, 'glass', 'a refused value changes nothing');
  assert.equal(disk.get(KEY), 'glass');
  assert.equal(page.look.setLook('glass'), false, 'the same look again is no change');
  assert.deepEqual(page.chosen, []);
}

// Without storage the choice still works for this window.
{
  const page = open(new Map(), { locked: true });
  assert.equal(page.look.getLook(), 'classic');
  assert.equal(page.look.setLook('glass'), true);
  assert.equal(page.dataset.look, 'glass');
  assert.deepEqual(page.reported, ['look-save']);
}

// Light and dark are a choice of their own: every pair, both ways, and saved apart.
for (const theme of ['light', 'dark', 'system']) for (const look of ['classic', 'glass']) {
  const disk = new Map(), page = open(disk);
  page.theme.setTheme(theme);
  page.look.setLook(look);
  const shown = theme === 'system' ? 'dark' : theme;
  assert.equal(page.dataset.theme, shown, `${look} leaves ${theme} alone`);
  assert.equal(page.dataset.look, look === 'glass' ? 'glass' : undefined);
  const next = open(disk);
  assert.deepEqual([next.dataset.theme, next.look.getLook()], [shown, look], `${theme} with ${look} comes back`);
  next.theme.setTheme(shown === 'dark' ? 'light' : 'dark');
  assert.equal(next.look.getLook(), look, 'changing the theme keeps the look');
}

// An open window follows the others, without saving again or answering back.
{
  const disk = new Map(), here = open(disk), there = open(disk);
  here.look.setLook('glass');
  there.hear('whitebox:theme:v1');
  assert.equal(there.look.getLook(), 'classic', 'another key says nothing about the look');
  there.hear(KEY);
  assert.equal(there.dataset.look, 'glass');
  assert.deepEqual(there.chosen, ['glass'], 'Settings open there shows it too');
  disk.clear();
  there.hear(null);
  assert.equal(there.look.getLook(), 'classic', 'cleared storage is the default look');
  assert.equal(disk.size, 0, 'following another window writes nothing');
}

// Every page of the desktop app has the look before its first style.
const pages = { 'index.html': 'styles-workspace-glass.css', 'detached.html': 'styles-workspace-glass.css', 'tray-popover.html': 'tray-popover.css', 'attention-popup.html': 'attention-popup.css' };
for (const [page, own] of Object.entries(pages)) {
  const html = read(page), links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/gu)].map(match => match[1]);
  const script = html.indexOf('<script src="look.js"></script>');
  assert(script > 0 && script < html.indexOf('<link rel="stylesheet"'), `${page} knows its look before the first style (no flash)`);
  assert(links.includes('glass.css') && links.indexOf('glass.css') < links.indexOf(own), `${page} has the material before the rules that use it`);
}

// No glass rule reaches the classic look: every selector asks for the look.
const plain = css => css.replace(/\/\*[\s\S]*?\*\//gu, '');
function selectors(css) {
  const found = [];
  let text = '', keyframes = 0, depth = 0;
  for (const char of plain(css)) {
    if (char === '{') { const head = text.trim(); depth += 1; if (/^@keyframes/u.test(head)) keyframes = depth; if (head && !head.startsWith('@') && !keyframes) found.push(head); text = ''; }
    else if (char === '}') { if (keyframes === depth) keyframes = 0; depth -= 1; text = ''; }
    else if (char === ';') text = '';
    else text += char;
  }
  return found;
}
// A comma inside :is(...) does not start another selector.
function branches(selector) {
  const parts = [''];
  let depth = 0;
  for (const char of selector) { if (char === '(') depth += 1; if (char === ')') depth -= 1; if (char === ',' && !depth) parts.push(''); else parts[parts.length - 1] += char; }
  return parts.map(part => part.trim());
}
const sheets = { 'glass.css': read('glass.css'), 'styles-workspace-glass.css': read('styles-workspace-glass.css') };
for (const file of ['tray-popover.css', 'attention-popup.css']) {
  const css = read(file), start = css.indexOf('/* Liquid Glass (glass.css)');
  assert(start > 0, `${file} has its glass rules in one part at its end`);
  assert(!/data-look|--lg-/u.test(css.slice(0, start)), `${file}: nothing before that part knows the glass look`);
  sheets[file] = css.slice(start);
}
for (const [file, css] of Object.entries(sheets)) for (const selector of selectors(css)) for (const branch of branches(selector)) assert(branch.startsWith(':root[data-look="glass"]'), `${file}: "${branch}" could match the classic look`);

// Asked for less transparency, no glass blurs: each filter is a token, and each token has its "none".
const material = plain(sheets['glass.css']), solid = material.slice(material.indexOf('@media (prefers-reduced-transparency: reduce)'));
for (const [file, css] of Object.entries(sheets)) for (const [, value] of plain(css).matchAll(/(?<![\w-])backdrop-filter:\s*([^;}]+)/gu)) {
  const token = value.trim().match(/^var\((--lg-[\w-]+-filter)\)$/u)?.[1];
  assert(token, `${file}: "${value.trim()}" would stay on with less transparency; use a token of glass.css`);
  assert(solid.includes(`${token}: none`), `${token} is off with less transparency`);
}
// Every token used is defined, so no surface falls back to nothing.
const tokens = new Set([...material.matchAll(/(--lg-[\w-]+)\s*:/gu)].map(match => match[1]));
for (const [file, css] of Object.entries(sheets)) for (const [, name] of css.matchAll(/var\((--lg-[\w-]+)/gu)) assert(tokens.has(name), `${file} uses ${name}, which glass.css does not define`);

// The words of the choice, in every language of the app.
const words = read('terminal-workspace-i18n.js');
for (const word of ['화면 스타일', '라이트·다크와 따로 고릅니다', '기본', '리퀴드 글래스']) assert(new RegExp(`\\[(['"])${word}\\1, *(['"])[^'"]+\\2, *(['"])[^'"]+\\3\\]`, 'u').test(words), `"${word}" has English and Chinese`);
