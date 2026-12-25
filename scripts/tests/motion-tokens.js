'use strict';
// Every page takes its motion from renderer/motion.css (docs/MOTION.md): linked
// before the sheets that use it, no length written by hand, repeats only through
// the status tokens, and reduced motion turned off in one place.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = css => css.replace(/\/\*[\s\S]*?\*\//gu, '');

const tokens = plain(read('renderer/motion.css'));
const [normal, reduced] = [/^:root\s*\{([^}]*)\}/mu, /prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([^}]*)\}/u].map(pattern => tokens.match(pattern)[1]);
const values = text => new Map([...text.matchAll(/(--motion-[\w-]+):\s*([^;]+);/gu)].map(match => [match[1], match[2].trim()]));
const defined = values(normal), still = values(reduced);
for (const [name, value] of defined) {
  if (!/^\d+(?:ms|px)$/u.test(value)) continue;
  if (name === '--motion-hover-wait') assert(!still.has(name), 'the hover wait prevents wrong clicks and survives reduced motion');
  else assert.match(still.get(name) || '', /^0(?:ms|px)$/u, `${name} becomes nothing with reduced motion`);
}

const sheets = [...fs.readdirSync(path.join(root, 'renderer')).filter(name => name.endsWith('.css') && name !== 'motion.css').map(name => `renderer/${name}`), 'renderer/phone/phone.css'];
for (const file of sheets) {
  const css = plain(read(file));
  for (const [, name] of css.matchAll(/var\((--motion-[\w-]+)/gu)) assert(defined.has(name), `${file} uses ${name}, which motion.css does not define`);
  for (const [declaration, , value] of css.matchAll(/(?<![\w-])(transition|animation)(?:-duration|-delay)?\s*:\s*([^;}]+)/gu)) {
    // The highlight of a group just made is the one longer exception (SIDE-07).
    if (value.includes('wb-group-born')) continue;
    for (const [length] of value.matchAll(/(?<![\w.-])[\d.]+m?s\b/gu)) assert.match(length, /^0m?s$/u, `${file}: use a motion token instead of ${length} in "${declaration}"`);
    if (/\binfinite\b/u.test(value)) assert.match(value, /var\(--motion-(?:spin|pulse|pulse-slow)\)/u, `${file}: a repeat is a status, see rule 9: "${declaration}"`);
  }
}

const served = { '/chat.css': 'renderer/styles-terminal-chat.css', '/motion.css': 'renderer/motion.css', '/phone.css': 'renderer/phone/phone.css' };
for (const page of ['renderer/index.html', 'renderer/detached.html', 'renderer/attention-popup.html', 'renderer/tray-popover.html', 'renderer/phone/index.html']) {
  const links = [...read(page).matchAll(/<link rel="stylesheet" href="([^"]+)"/gu)].map(match => served[match[1]] || path.posix.join(path.posix.dirname(page), match[1]));
  assert.equal(links[0], 'renderer/motion.css', `${page} links the motion tokens first`);
}
const phone = read('renderer/phone/index.html'), shell = read('renderer/phone/sw.js').match(/const SHELL = \[([^\]]*)\]/u)[1];
for (const [, asset] of phone.matchAll(/(?:src|href)="(\/[^"]+)"/gu)) assert(shell.includes(`'${asset}'`), `${asset} is kept on the phone for opening without the computer`);
console.log(`PASS motion tokens: ${defined.size} tokens, ${sheets.length} sheets without hand-written lengths, 5 pages linked, reduced motion in one place`);
