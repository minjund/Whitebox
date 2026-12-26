'use strict';
// Whitebox's own parts around claude-stub.js: a temporary home with three
// accounts (chat-accounts.js), and the collaboration and conversation reader as
// main.js puts them together. No real Claude folder or login is read.
const fs = require('node:fs');
const path = require('node:path');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { TerminalReviewCompletion } = require('../../src/terminalReviewCompletion');
const { TerminalConversation } = require('../../src/terminalConversation');
const { TerminalLogHistory } = require('../../src/terminalLogHistory');
const { ChatProviders } = require('../../src/chatProviders');
const { AccountSwitchStore } = require('../../src/accountSwitchStore');
const { claudeHomes } = require('../../src/claudeHomes');
const { accountsHome } = require('./chat-accounts');

function stubApp({ root, manager, monitor, directory = path.join(root, 'state'), ...collaboration }) {
  const home = accountsHome(root), bin = path.join(root, 'node_modules/@anthropic-ai/claude-code');
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'claude-stub.js'), path.join(bin, 'claude')); fs.chmodSync(path.join(bin, 'claude'), 0o755);
  const env = { ...process.env, HOME: home.home, PATH: `${bin}:${process.env.PATH}` };
  const logs = new TerminalLogHistory({ file: path.join(root, 'logs.json') });
  // Called again it is the app after a restart: only what is on the disk is left.
  const make = () => {
    const completion = new TerminalReviewCompletion({ claudeHomes: () => claudeHomes({ home: home.home, env: {} }) });
    const app = new TerminalCollaboration({ directory, enableControl: false, accounts: home.accounts, manager: () => manager, monitor, completion,
      accountSwitches: new AccountSwitchStore({ file: path.join(root, 'switches.json') }), ...collaboration,
      chatProviders: new ChatProviders({ env, resolve: id => { if (id !== 'claude') throw new Error('no'); return path.join(bin, 'claude'); }, shellCommands: async () => ({ path: '', claude: '', codex: '' }), version: async () => '2.1.357', models: async () => ({}), options: async () => ({}) }) });
    return { app, reader: new TerminalConversation({ manager: () => manager, monitor, completion, logs, switches: () => app.switches.store.finished() }) };
  };
  return { ...home, bin, directory, env, make,
    set: (account, value) => fs.writeFileSync(path.join(home.dirs[account], 'stub.json'), JSON.stringify(value)),
    runs: () => fs.readFileSync(path.join(home.home, 'runs.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(run => !run.print) };
}

module.exports = { stubApp };
