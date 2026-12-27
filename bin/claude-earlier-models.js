'use strict';
// Earlier Claude models that the /model menu leaves out. Claude Code's own
// `modelPicker` setting (2.1.242 and newer) adds them to it for one process, so
// one can be used for this conversation only: `/model <id>` would save it as the
// person's default. Claude drops the ones this account cannot use.
const fs = require('fs');
const os = require('os');
const path = require('path');

// id -> the level Claude Code 2.1.357 starts it with ('' = it has no levels).
const EARLIER_MODELS = {
  'claude-opus-5-5': 'medium', 'claude-opus-5': 'high', 'claude-opus-4-8': 'high', 'claude-opus-4-7': 'xhigh', 'claude-opus-4-6': 'high', 'claude-opus-4-5': 'high',
  'claude-fable-5-1': 'high', 'claude-fable-5': 'high',
  'claude-sonnet-5-5': 'medium', 'claude-sonnet-5': 'high', 'claude-sonnet-4-6': 'high', 'claude-haiku-4-5': '',
};
// The setting to pass. {} when the person has rows of their own: Claude takes one
// list only, and theirs stays.
function earlierModelSettings(env = process.env) {
  const file = path.join(env.CLAUDE_CONFIG_DIR || path.join(process.platform !== 'win32' && env.HOME || os.homedir(), '.claude'), 'settings.json');
  try { if (JSON.parse(fs.readFileSync(file, 'utf8')).modelPicker) return {}; } catch { /* No settings, or none Claude can read either. */ }
  return { modelPicker: { options: Object.keys(EARLIER_MODELS).map(model => ({ model, description: 'Earlier model' })) } };
}
// Whether a running Claude was started with those rows. On Windows they are in the
// settings file of a new chat (src/chatStart.js).
const hasEarlierModels = commandLine => /"modelPicker":|[\\/]claude(?:-fast)?(?:-ultracode)?\.settings\.json/u.test(String(commandLine || ''));

module.exports = { EARLIER_MODELS, earlierModelSettings, hasEarlierModels };
