'use strict';
// The lens of Liquid Glass (glass.css): what lies below a floating piece is bent at its rim, as
// real glass does it. An SVG filter moves every pixel by a map, and a map fits one size only, so
// each piece gets the one of its own size and corner; equal sizes share it. Without this script or
// without an SVG filter the piece keeps the plain blur of glass.css.
(() => {
  const NS = 'http://www.w3.org/2000/svg', page = document.documentElement;
  // Measured on macOS 27's own glass: all bending happens in the outer 8 px, where the rim shows
  // what lies up to 42 px further inside. The middle stays clear.
  const BAND = 9, REACH = 42;
  // The tone: brightness by brightness (0..1), colour kept. Capped where text needs it (4.5:1).
  const TONE = { dark: [.115, .22, .275, .3, .31, .315, .31], light: [.64, .7, .765, .825, .885, .94, 1] };
  const LUMA = '.2126 .7152 .0722 0 0', made = new Map(), seen = new Set();
  const ground = () => node('feFlood', { style: 'flood-color:var(--lg-ground)', result: 'ground' });
  let host = null;
  const node = (name, attrs, ...kids) => { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };

  // `corners`: the radius of each, from the top left on, clockwise.
  function map(w, h, corners) {
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const context = canvas.getContext('2d'), image = context.createImageData(w, h), data = image.data;
    const cx = w / 2, cy = h / 2, reach = Math.min(REACH, Math.min(w, h) * .55);
    for (let y = 0, at = 0; y < h; y++) for (let x = 0; x < w; x++, at += 4) {
      const px = x + .5 - cx, py = y + .5 - cy, r = corners[py < 0 ? (px < 0 ? 0 : 1) : (px < 0 ? 3 : 2)];
      // How deep inside the rounded edge.
      const qx = Math.abs(px) - (cx - r), qy = Math.abs(py) - (cy - r), depth = r - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
      // The way in. It turns round the corner over the whole band, however tight the corner is:
      // from one side straight to the other it would tear the picture along the diagonal.
      const turn = Math.min(Math.max(r, BAND + 4), cx, cy), sx = Math.max(0, Math.abs(px) - (cx - turn)), sy = Math.max(0, Math.abs(py) - (cy - turn)), l = Math.hypot(sx, sy) || 1;
      const t = Math.max(0, 1 - Math.max(0, depth) / BAND), pull = t * t * reach / (2 * REACH);
      data[at] = Math.round(128 - Math.sign(px) * sx / l * pull * 255); data[at + 1] = Math.round(128 - Math.sign(py) * sy / l * pull * 255); data[at + 2] = 128; data[at + 3] = 255;
    }
    context.putImageData(image, 0, 0); return canvas.toDataURL();
  }

  // A pane dragged through many sizes leaves a filter for each it rested at.
  function prune(keep) {
    const used = new Set([keep, ...[...seen].map(piece => piece.style.getPropertyValue('--lg-lens').slice(6, -2))]);
    for (const [key, id] of made) if (!used.has(id)) { made.delete(key); document.getElementById(id)?.remove(); }
  }

  function filter(w, h, corners, blur, theme) {
    const key = [w, h, ...corners, blur, theme].join('-');
    if (!made.has(key)) {
      const id = 'wb-lens-' + key.replaceAll('.', '_'), curve = TONE[theme], steps = curve.length - 1;
      // Its brightness moves from L to TONE(L): what is added and what is taken away, apart. Together
      // they keep the alpha as it is: below the glass the page itself can be clear.
      const step = sign => curve.map((to, i) => Math.max(0, sign * (to - i / steps)).toFixed(4)).join(' ');
      host.append(node('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' },
        node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: blur, edgeMode: 'duplicate', result: 'blurred' }),
        // The page is half clear where the desktop shows. The browser lays the filtered picture over the
        // sharp one, so a half clear result lets sharp letters through: an even ground (glass.css) closes it.
        ground(),
        node('feComposite', { in: 'blurred', in2: 'ground', operator: 'over', result: 'soft' }),
        node('feImage', { href: map(w, h, corners), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }),
        node('feDisplacementMap', { in: 'soft', in2: 'map', scale: 2 * REACH, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }),
        node('feColorMatrix', { in: 'bent', type: 'matrix', values: `${LUMA} ${LUMA} ${LUMA} 0 0 0 1 0`, result: 'luma' }),
        node('feComponentTransfer', { in: 'luma', result: 'more' }, ...['R', 'G', 'B'].map(c => node('feFunc' + c, { type: 'table', tableValues: step(1) }))),
        node('feComponentTransfer', { in: 'luma', result: 'less' }, ...['R', 'G', 'B'].map(c => node('feFunc' + c, { type: 'table', tableValues: step(-1) }))),
        node('feComposite', { in: 'bent', in2: 'more', operator: 'arithmetic', k1: 0, k2: .5, k3: .5, k4: 0, result: 'half' }),
        node('feComposite', { in: 'half', in2: 'less', operator: 'arithmetic', k1: 0, k2: 2, k3: -1, k4: 0, result: 'toned' }),
        node('feColorMatrix', { in: 'toned', type: 'saturate', values: theme === 'dark' ? .8 : 1.25 })));
      made.set(key, id);
      if (made.size > 48) prune(id);
    }
    return `url("#${made.get(key)}")`;
  }

  // The same even ground for the plain blur, while a piece has no lens yet (--lg-float-filter in glass.css).
  host = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' },
    node('filter', { id: 'wb-lens-ground', x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }, ground(), node('feComposite', { in: 'SourceGraphic', in2: 'ground', operator: 'over' })));
  document.body.append(host);

  // The floating pieces. Each gets --lg-lens once its size is still; while it changes, the plain blur.
  const PIECES = '.wb-chat-composer.is-rich, .wb-chat-usage, .wb-chat-account, .wb-chat-notice, .wb-pane:has(> .wb-chat:not([hidden])) > header, .wb-chat-menu, .wb-chat-slash, .wb-background-popover, .wb-color-picker, .wb-group-menu, .wb-review-popup, dialog:not(#wbSettings), .wb-settings-form';
  const wait = new Map(), solid = matchMedia('(prefers-reduced-transparency: reduce)');
  function fit(piece) {
    wait.delete(piece);
    if (!piece.isConnected) { seen.delete(piece); sizes.unobserve(piece); return; }
    const w = piece.offsetWidth, h = piece.offsetHeight;
    if (!w || !h || page.dataset.look !== 'glass' || solid.matches) { piece.style.removeProperty('--lg-lens'); return; }
    const style = getComputedStyle(piece), corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(name => Math.round(Math.min(parseFloat(style[`border${name}Radius`]) || 0, w / 2, h / 2)));
    piece.style.setProperty('--lg-lens', filter(w, h, corners, h > 60 ? 10 : 7, page.dataset.theme === 'light' ? 'light' : 'dark'));
  }
  const settle = (piece, after = 90) => { clearTimeout(wait.get(piece)); wait.set(piece, setTimeout(fit, after, piece)); };
  const sizes = new ResizeObserver(entries => { for (const { target } of entries) { if (target.style.getPropertyValue('--lg-lens')) target.style.removeProperty('--lg-lens'); settle(target); } });
  let queued = false;
  const find = () => { queued = false; if (page.dataset.look !== 'glass') return; for (const piece of document.querySelectorAll(PIECES)) if (!seen.has(piece)) { seen.add(piece); fit(piece); sizes.observe(piece); } };
  const look = () => { if (!queued) { queued = true; requestAnimationFrame(find); } };
  const again = () => { look(); for (const piece of seen) settle(piece, 0); };
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(again).observe(page, { attributes: true, attributeFilter: ['data-look', 'data-theme'] });
  solid.addEventListener('change', again); look();
  window.WhiteboxGlassLens = Object.freeze({ filter, map });
})();
