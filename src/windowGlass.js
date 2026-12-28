'use strict';

// The Liquid Glass look (renderer/look.js) on macOS lets the desktop through the window: the
// system blurs what lies behind it (vibrancy) and the page paints its own thin tint on that. Only
// the glass look asks for it. For every other look, system or setting the options stay empty and
// the window keeps the opaque background it always had, which also shows if vibrancy is missing.
const MATERIAL = 'popover'; // passes the most colour of the materials whose brightness still suits text

function windowGlass({ platform, look, reducedTransparency = false }) { return platform === 'darwin' && look === 'glass' && !reducedTransparency; }
// 'active': the glass does not turn grey while another app is in front.
function windowGlassOptions(state, material = MATERIAL) { return windowGlass(state) ? { vibrancy: material, visualEffectState: 'active', backgroundColor: '#00000000' } : {}; }
function syncWindowGlass(window, state, background, material = MATERIAL) {
  const on = windowGlass(state);
  // On: first the blur, then the hole. Off: first the opaque colour. The desktop is never bare.
  if (on) { window.setVibrancy(material); window.setBackgroundColor('#00000000'); } else { window.setBackgroundColor(background); window.setVibrancy(null); }
}
module.exports = { MATERIAL, windowGlass, windowGlassOptions, syncWindowGlass };
