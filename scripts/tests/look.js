'use strict';
// The look of the app (renderer/look.js): classic or Liquid Glass, how clear the glass is, and the
// colour theme. The choices themselves, and what keeps the app's own look as it was: no rule of
// the glass or of a colour theme can match without its choice.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, 'renderer', file), 'utf8').replace(/\r\n/gu, '\n');
const KEY = 'whitebox:look:v1', COLORS = 'whitebox:colors:v1', CLEAR = 'whitebox:glass-clear:v1';
const DESKTOP = { through: true, restart: false };

// One window's page with the real scripts. `disk` is the storage the windows share.
function open(disk = new Map(), { locked = false, answer = null } = {}) {
  const listeners = new Map(), dataset = {}, chosen = [], reported = [], told = [], inline = new Map(), seen = [];
  const window = {
    addEventListener: (type, listener) => listeners.set(type, [...(listeners.get(type) || []), listener]),
    dispatchEvent: event => { seen.push(event.type); if (event.type === 'whitebox:look-chosen') chosen.push(event.detail.look); (listeners.get(event.type) || []).forEach(listener => listener(event)); return true; },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    whitebox: { setLookAppearance: async look => { told.push({ ...look }); return answer && { look: look.look, ...answer }; } },
    WhiteboxRendererUtils: { reportRecoverableError: name => reported.push(name) },
  };
  const localStorage = {
    getItem: key => { if (locked) throw new Error('no storage'); return disk.get(key) ?? null; },
    setItem: (key, value) => { if (locked) throw new Error('no storage'); disk.set(key, String(value)); },
  };
  const document = { documentElement: { dataset, offsetHeight: 0, style: { setProperty: (name, value) => inline.set(name, value), removeProperty: name => inline.delete(name) } }, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, readyState: 'loading' };
  const context = vm.createContext({ window, document, localStorage, setTimeout, CustomEvent: class { constructor(type, { detail } = {}) { this.type = type; this.detail = detail; } } });
  for (const file of ['color-themes.js', 'look.js', 'theme.js']) vm.runInContext(read(file), context, { filename: file });
  return { look: window.WhiteboxLook, theme: window.WhiteboxTheme, themes: window.WhiteboxColorThemes, dataset, chosen, reported, told, inline, seen, hear: key => window.dispatchEvent({ type: 'storage', key }) };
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

// How clear the glass is: a whole number to 100, on the page only where it differs from the material's own.
{
  const disk = new Map([[KEY, 'glass']]), page = open(disk);
  assert.equal(page.look.getClear(), 60);
  assert.equal(page.inline.size, 0, 'the usual glass is the style sheet alone');
  assert.equal(page.look.setClear(35, { persist: false }), true);
  assert.deepEqual([page.inline.get('--lg-clear'), disk.has(CLEAR)], ['0.35', false], 'a drag shows at once and is saved at its end');
  assert.equal(page.look.setClear(35), false);
  assert.equal(disk.get(CLEAR), '35');
  assert.equal(open(disk).inline.get('--lg-clear'), '0.35', 'there again before anything is drawn');
  for (const value of [-1, 101, 40.5, '40', NaN, null, undefined]) assert.equal(page.look.setClear(value), false, `${value} is not a step`);
  for (const end of [0, 100]) { assert.equal(page.look.setClear(end), true); assert.equal(open(disk).look.getClear(), end); }
  assert(!page.seen.includes('whitebox:look-painted'), 'the terminals are not drawn again for it');
  page.look.setLook('classic');
  assert.equal(page.inline.size, 0, 'the classic look has no trace of it');
  page.look.setClear(60);
  assert.equal(page.look.setLook('glass') && page.inline.size, 0, 'back to the usual glass');
  for (const saved of ['', '-5', '101', '1e2', '40.5', 'clear', '0x10']) assert.equal(open(new Map([[KEY, 'glass'], [CLEAR, saved]])).look.getClear(), 60, `"${saved}" is not a step`);
}

// The colours: a choice of their own, beside the look and light and dark.
{
  const disk = new Map(), page = open(disk), ids = page.themes.IDS;
  assert.deepEqual([page.look.getColors(), 'colors' in page.dataset], ['default', false], 'the app\'s own colours leave the page unmarked');
  for (const id of ids.slice(1)) for (const look of ['classic', 'glass']) for (const theme of ['light', 'dark']) {
    page.look.setColors(id); page.look.setLook(look); page.theme.setTheme(theme);
    const next = open(disk);
    assert.deepEqual([next.dataset.colors, next.look.getLook(), next.dataset.theme], [id, look, theme], `${id}, ${look}, ${theme} come back together`);
  }
  for (const value of ['solarized', '', 'Nord', null, undefined, 'constructor', '__proto__']) assert.equal(page.look.setColors(value), false, `${value} is not a theme`);
  for (const saved of ['solarized', '', 'null', 'constructor']) { const next = open(new Map([[COLORS, saved]])); assert.deepEqual([next.look.getColors(), 'colors' in next.dataset], ['default', false]); }
  assert.equal(page.look.setColors('default'), true);
  assert.deepEqual(['colors' in page.dataset, 'colors' in open(disk).dataset], [false, false]);
  assert.equal(page.seen.filter(type => type === 'whitebox:look-painted').length, page.seen.filter(type => type === 'whitebox:look-chosen').length, 'the terminals follow each colour and look');
}

// The window is told what lies behind the page, and answers whether the desktop can show through it.
async function windows() {
  const disk = new Map([[KEY, 'glass'], [COLORS, 'nord']]), page = open(disk, { answer: DESKTOP });
  assert.deepEqual(page.told, [{ look: 'glass', colors: 'nord' }], 'at the start');
  assert.deepEqual({ ...page.look.windowGlass() }, { through: false, restart: false }, 'nothing is promised before the answer');
  await new Promise(setImmediate);
  assert.deepEqual([{ ...page.look.windowGlass() }, page.seen.includes('whitebox:look-window')], [DESKTOP, true]);
  page.look.setClear(10); page.theme.setTheme('light');
  assert.equal(page.told.length, 1, 'neither the clearness nor light and dark concern this message');
  page.look.setColors('gruvbox'); page.look.setLook('classic');
  assert.deepEqual(page.told.slice(1), [{ look: 'glass', colors: 'gruvbox' }, { look: 'classic', colors: 'gruvbox' }]);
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
  here.look.setColors('nord'); there.hear(COLORS); here.look.setClear(20); there.hear(CLEAR);
  assert.deepEqual([there.dataset.colors, there.inline.get('--lg-clear')], ['nord', '0.2'], 'colours and clearness too');
  disk.clear();
  there.hear(null);
  assert.deepEqual([there.look.getColors(), there.look.getClear(), there.inline.size], ['default', 60, 0]);
  assert.equal(there.look.getLook(), 'classic', 'cleared storage is the default look');
  assert.equal(disk.size, 0, 'following another window writes nothing');
}

// Every page of the desktop app has the look before its first style.
const pages = { 'index.html': 'styles-workspace-glass.css', 'detached.html': 'styles-workspace-glass.css', 'tray-popover.html': 'tray-popover.css', 'attention-popup.html': 'attention-popup.css' };
for (const [page, own] of Object.entries(pages)) {
  const html = read(page), links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/gu)].map(match => match[1]);
  const script = html.indexOf('<script src="look.js"></script>');
  assert(script > 0 && script < html.indexOf('<link rel="stylesheet"'), `${page} knows its look before the first style (no flash)`);
  const colors = html.indexOf('<script src="color-themes.js"></script>');
  assert(colors > 0 && colors < script, `${page} has the colour themes before it asks for one`);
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
const own = { 'styles-color-themes.css': read('styles-color-themes.css') }; // the colour themes' rules; the popups have theirs before their glass
const sheets = { 'glass.css': read('glass.css'), 'styles-workspace-glass.css': read('styles-workspace-glass.css') };
for (const file of ['tray-popover.css', 'attention-popup.css']) {
  const css = read(file), start = css.indexOf('/* Liquid Glass (glass.css)');
  assert(start > 0, `${file} has its glass rules in one part at its end`);
  const themed = css.indexOf('/* A colour theme (color-themes.js)');
  assert(themed > 0 && themed < start && !/data-look="|--lg-/u.test(css.slice(0, themed)), `${file}: nothing before those parts knows the glass look`);
  assert(!/data-colors|--ct-/u.test(css.slice(0, themed)), `${file}: nor a colour theme`);
  own[file] = css.slice(themed, start);
  sheets[file] = css.slice(start);
}
for (const [file, css] of Object.entries(sheets)) for (const selector of selectors(css)) for (const branch of branches(selector)) assert(branch.startsWith(':root[data-look="glass"]'), `${file}: "${branch}" could match the classic look`);
for (const [file, css] of Object.entries(own)) for (const selector of selectors(css)) for (const branch of branches(selector)) assert(branch.startsWith(':root[data-colors]'), `${file}: "${branch}" could match the app's own colours`);

// Asked for less transparency, no glass blurs: each filter is a token, and each token has its "none".
const material = plain(sheets['glass.css']), solid = material.slice(material.indexOf('@media (prefers-reduced-transparency: reduce)'));
for (const [file, css] of Object.entries(sheets)) for (const [, value] of plain(css).matchAll(/(?<![\w-])backdrop-filter:\s*([^;}]+)/gu)) {
  if (value.trim() === 'none') continue;
  const names = value.trim().match(/^var\((?:(--lg-lens), var\()?(--lg-[\w-]+-filter)\)?\)$/u)?.slice(1).filter(Boolean);
  assert(names, `${file}: "${value.trim()}" would stay on with less transparency; use a token of glass.css`);
  for (const token of names) assert(solid.includes(`${token}: none`), `${token} is off with less transparency`);
}
// Corners: three steps (glass.css), one of them less the gap to what lies around it, or a real circle.
const STEP = 'var\\(--lg-r-(?:surface|control|small)\\)', CORNER = new RegExp(`^(?:0|inherit|${STEP}|calc\\(${STEP} - [1-9]px\\))$`, 'u');
const ROUND = ['.wb-chat-send', '.wb-inbox-row b', '.wb-stale-row b', '.wb-chat-switch', '#wbSettings .wb-setting-switch input', '#wbNone#wbNone#wbNone']; // buttons that are circles, single numbers, switches
assert.deepEqual([...material.matchAll(/--lg-r-([\w-]+):\s*(\d+)px/gu)].map(match => match[1]), ['surface', 'control', 'small', 'round'], 'no other step');
for (const [file, css] of Object.entries(sheets)) for (const [, head, body] of plain(css).matchAll(/([^{};]+)\{([^{}]*)\}/gu)) for (const [, name, value] of body.matchAll(/(?<![\w-])(border-(?:[a-z]+-)*radius|--tv-r|--wb-hit-r):\s*([^;]+)/gu)) {
  if (value.trim() === 'var(--lg-r-round)') { assert.deepEqual(branches(head.trim().replace(/^:root\[data-look="glass"\] #terminalWorkspace :is\((.*)\)$/su, '$1')), ROUND, `${file}: fully round is for circles and switches only`); continue; }
  for (const part of value.trim().split(/\s+(?![^(]*\))/u)) assert(CORNER.test(part), `${file}: ${name} "${value.trim()}" is not a step of glass.css`);
}
// A corner the classic sheets draw in px has its step here too: a new one is not to stay as it is there.
{
  const glass = plain(sheets['styles-workspace-glass.css']), last = selector => {   // the thing itself: ".card > header i" is not ".card", ".card:hover" is
    const own = selector.replace('#terminalWorkspace', '').replace(/:(?:has|not)\([^()]*\)/gu, '').replace(/:is\(/gu, ' ').replace(/:not\(.*/su, '').replace(/::?[\w-]+/gu, '').replace(/(?<=[\w-])\[.*?\]/gu, '').replace(/[\s>()]+/gu, ' ').trim();
    return (own.match(/[.#][\w-]+(?=[^.#]*$).*/u) || own.match(/[a-z]+(?=[^a-z]*$)/u) || [''])[0];
  };
  const corners = new Set([...glass.slice(glass.indexOf('{ --wb-hit-r:')).matchAll(/\}([^{}]+)\{/gu)].flatMap(match => match[1].split(',').map(last)));
  const classic = fs.readdirSync(path.join(root, 'renderer')).filter(file => /^(?:styles-|dev-marker)[\w-]*\.css$/u.test(file) && file !== 'styles-workspace-glass.css');
  const pages = fs.readdirSync(path.join(root, 'renderer')).filter(file => /\.(?:js|html)$/u.test(file)).map(read).join('\n');   // a class nothing puts on the page has no corner
  const missing = new Set(), undrawn = ['.wb-pane.is-separate-panel:after', '.wb-panel-group.active::before'];   // lines a later sheet takes away
  const step = Number(material.match(/--lg-r-small:\s*(\d+)px/u)[1]), plainButton = '#terminalWorkspace button';   // the button without a class: below every other rule, and already of this step
  assert(new RegExp(`${plainButton} \\{[^}]*border-radius: ${step}px`, 'u').test(read('styles-terminal-workspace.css')));
  for (const file of classic) for (const [, head, body] of plain(read(file)).matchAll(/([^{};]+)\{([^{}]*)\}/gu)) {
    if (!/(?<![\w-])border-(?:[a-z]+-)*radius:[^;]*\dpx/u.test(body)) continue;
    for (const branch of branches(head.trim())) { const name = last(branch); if (name && branch !== plainButton && !undrawn.includes(branch) && pages.includes(name.match(/[\w-]+/u)[0]) && !corners.has(name) && !(/ (?:input|select)$/u.test(name) && corners.has(name.split(' ').pop()))) missing.add(`${file}: ${branch}`); }
  }
  assert.deepEqual([...missing], [], 'corners without a step on glass');
}
// Every token used is defined, so no surface falls back to nothing.
const LOCAL = new Set(['--lg-tint']); // only some have it: always used with its own fallback
for (const css of Object.values(sheets)) for (const name of LOCAL) assert(!css.includes(`var(${name})`), `${name} needs a fallback`);
const tokens = new Set([...material.matchAll(/(--lg-[\w-]+)\s*:/gu)].map(match => match[1]));
for (const [file, css] of Object.entries(sheets)) for (const [, name] of css.matchAll(/var\((--lg-[\w-]+)/gu)) assert(tokens.has(name) || LOCAL.has(name), `${file} uses ${name}, which glass.css does not define`);

// Its page in Settings has every word in every language of the app.
const words = read('terminal-workspace-i18n.js'), settings = read('settings-theme.js');
const korean = [...new Set([...settings.replace(/^\s*\/\/.*$/gmu, '').matchAll(/>([^<>$`]*[가-힣][^<>$`]*)<|'([^'\n]*[가-힣][^'\n]*)'|"([^"\n<>]*[가-힣][^"\n<>]*)"/gu)].map(match => match[1] || match[2] || match[3]))];
assert(korean.length > 15, `the words of the page were found: ${korean.length}`);
for (const word of korean) assert(new RegExp(`\\[(['"])${word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\1, *(['"]).+?\\2, *(['"]).+?\\3\\]`, 'u').test(words), `"${word}" has English and Chinese`);
windows().catch(error => { console.error(error); process.exitCode = 1; });
