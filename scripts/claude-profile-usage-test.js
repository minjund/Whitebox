'use strict';

// Every Claude profile folder has its own login, limits, reason and waits.
// Temporary homes and a fake endpoint only: no real login is read.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ClaudeProfileUsage, readClaudeLogin, keychainServices } = require('../src/claudeProfileUsage');
const { claudeProfileId } = require('../src/claudeHomes');
const { ClaudeProfileVisibilityStore } = require('../src/claudeProfileVisibilityStore');
const { TerminalReviewCompletion } = require('../src/terminalReviewCompletion');
const { TerminalActivity } = require('../src/terminalActivity');

const MINUTE = 60_000;
const usageReply = used => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ five_hour: { utilization: used, resets_at: '2030-01-01T00:00:00Z' }, seven_day: { utilization: used + 1 } }) });
const errorReply = (status, retryAfter = null) => ({ ok: false, status, headers: { get: name => name === 'retry-after' ? retryAfter : null } });

module.exports = async function claudeProfileUsageTest() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'whitebox-claude-profiles-'));
  let count = 0;
  async function fixture() {
    const home = path.join(root, `home-${++count}`), cacheFile = path.join(root, `cache-${count}.json`);
    const world = { home, cacheFile, clock: Date.parse('2029-12-31T20:00:00Z'), calls: [], replies: {} };
    world.dir = name => path.join(home, name ? `.claude-${name}` : '.claude');
    world.signIn = async (name, { token = `fake-login-${name || 'default'}`, account = `person-${name || 'default'}`, expiresAt = world.clock + 600 * MINUTE, ...login } = {}) => {
      await fs.mkdir(path.join(world.dir(name), 'projects'), { recursive: true });
      await fs.writeFile(path.join(world.dir(name), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: token, expiresAt, refreshToken: 'fake-login-refresh', accountUuid: account, organizationUuid: 'org', ...login } }));
    };
    world.open = (options = {}) => new ClaudeProfileUsage({ home, env: {}, cacheFile, now: () => world.clock, answerMs: 2000,
      readLogin: args => readClaudeLogin({ ...args, platform: 'linux' }),
      fetchImpl: async (url, { headers }) => {
        const token = headers.authorization.replace('Bearer ', '');
        world.calls.push(token);
        const reply = world.replies[token];
        return typeof reply === 'function' ? reply() : reply || usageReply(10);
      }, ...options });
    await fs.mkdir(home);
    return world;
  }
  const names = result => result.profiles.map(item => item.name);
  const pick = (result, name) => result.profiles.find(item => item.name === name);

  try {
    { // Several profiles, a folder without a login, order, and no leaks.
      const world = await fixture();
      for (const name of ['', 'pb10', 'pb4', 'pb1']) await world.signIn(name);
      await fs.mkdir(world.dir('config')); await fs.writeFile(path.join(world.dir('config'), 'settings.json'), '{}');
      await fs.mkdir(world.dir('gateway')); await fs.writeFile(path.join(world.dir('gateway'), 'settings.json'), '{}');
      await fs.writeFile(path.join(world.dir('gateway'), '.credentials.json'), JSON.stringify({ mcpOAuth: { server: {} } }));
      world.replies['fake-login-pb4'] = usageReply(44);
      const usage = world.open(), result = await usage.collect();
      assert.deepEqual(names(result), ['', 'pb1', 'pb4', 'pb10'], 'default first, natural order, folders without a Claude login left out');
      assert.deepEqual(result.profiles.map(item => item.isDefault), [true, false, false, false]);
      const pb4 = pick(result, 'pb4');
      assert.deepEqual(Object.keys(pb4).sort(), ['available', 'folder', 'id', 'isDefault', 'loading', 'name', 'reason', 'shortWindow', 'stale', 'updatedAt', 'weekly']);
      assert.equal(pb4.shortWindow.usedPercent, 44); assert.equal(pb4.weekly.usedPercent, 45);
      assert.equal(pb4.shortWindow.resetsAt, '2030-01-01T00:00:00.000Z');
      assert.equal(pb4.folder, `~${path.sep}.claude-pb4`); assert.equal(pb4.id, claudeProfileId(world.dir('pb4')));
      assert.deepEqual([pb4.available, pb4.loading, pb4.stale, pb4.reason], [true, false, false, '']);
      assert.equal(result.profilesLoading, false);
      assert.equal(result.available, true); assert.equal(result.shortWindow.usedPercent, 10, 'the old fields are the default profile');
      assert.equal(result.stale, undefined);
      assert.equal(world.calls.length, 4, 'the default profile is asked once, folders without a login never');
      await usage.saving;
      const kept = await fs.readFile(world.cacheFile, 'utf8');
      for (const text of [kept, JSON.stringify(result)]) assert(!/fake-login|person-|Bearer/u.test(text), 'no token or account id leaves the reader');

      // A profile folder added while the app runs.
      await world.signIn('new');
      assert(names(await usage.collect()).includes('new'), 'a new folder shows on the next call');
      assert.equal(world.calls.length, 5, 'and asks only for itself');
      // A folder that signs in later.
      await world.signIn('config');
      assert(!names(await usage.collect()).includes('config'));
      world.clock += MINUTE;
      assert(names(await usage.collect()).includes('config'), 'a later login shows within a minute');
    }

    { // A folder without a Claude login that has a command of its own (src/claudeWrappers.js).
      const world = await fixture(), bin = path.join(root, 'commands'), late = path.join(root, 'shell-only');
      const command = async (folder, name) => { await fs.mkdir(folder, { recursive: true }); await fs.writeFile(path.join(folder, process.platform === 'win32' ? `${name}.cmd` : name), '', { mode: 0o755 }); };
      const folder = async (name, inside = 'projects') => { await fs.mkdir(path.join(world.dir(name), inside), { recursive: true }); await fs.writeFile(path.join(world.dir(name), 'settings.json'), '{}'); };
      for (const name of ['', 'both', 'lost']) await world.signIn(name);
      for (const name of ['gate', 'bare', 'mode', 'later']) await folder(name);
      await folder('unused', 'plugins');
      for (const name of ['gate', 'both', 'lost', 'unused']) await command(bin, `claude-${name}`);
      await fs.mkdir(path.join(bin, 'claude-bare')); // A folder is no command.
      if (process.platform !== 'win32') await fs.writeFile(path.join(bin, 'claude-mode'), '', { mode: 0o644 });
      await command(late, 'claude-later');
      await fs.writeFile(path.join(world.dir('lost'), '.credentials.json'), '{}');
      await fs.writeFile(path.join(world.dir('lost'), '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'person-lost', organizationType: 'claude_max' } }));
      let shells = 0;
      const usage = world.open({ env: { PATH: bin }, shellPath: async () => { shells++; return late; } }), result = await usage.collect();
      const windows = process.platform === 'win32';
      assert.deepEqual(names(result), ['', 'both', 'gate', ...(windows ? [] : ['later']), 'lost'], 'no command, one that cannot run and a folder Claude never kept a conversation in are left out');
      const gate = pick(result, 'gate');
      assert.deepEqual(gate, { id: claudeProfileId(world.dir('gate')), name: 'gate', folder: `~${path.sep}.claude-gate`, isDefault: false, available: false, loading: false, stale: false, reason: 'limits-unknown', updatedAt: '', shortWindow: null, weekly: null });
      assert.deepEqual([pick(result, 'both').available, pick(result, 'both').reason, pick(result, 'lost').reason], [true, '', 'login-required'], 'a login of its own comes first, a lost one too');
      assert.deepEqual([result.profilesLoading, world.calls.sort()], [false, ['fake-login-both', 'fake-login-default']], 'its limits are not asked for');
      await usage.collect(); world.clock += MINUTE; await usage.collect(); assert.equal(shells, windows ? 0 : 1, 'the shell is asked once');
      const account = async name => { const { wrapper, signedIn } = await usage.account(claudeProfileId(world.dir(name))); return [signedIn, wrapper?.name || '']; };
      assert.deepEqual([await account('gate'), await account('both'), await account('lost'), await account('bare')], [[true, 'claude-gate'], [true, ''], [false, ''], [false, '']]);
      await assert.rejects(usage.loginProfile(gate.id), /지금 다시 로그인하지 않아도/u);
      assert.equal(new ClaudeProfileVisibilityStore(path.join(root, 'hidden.json')).setHidden(gate.id, true).hidden[0], gate.id);
      assert.equal(new ClaudeProfileVisibilityStore(path.join(root, 'hidden.json')).decorate({ providers: { claude: result } }).providers.claude.profiles.find(item => item.name === 'gate').hidden, true, 'it can be hidden like any other');
      // It signs in there after all, or its command goes.
      await world.signIn('gate'); world.clock += MINUTE; assert.equal(pick(await usage.collect(), 'gate').available, true); assert.deepEqual(await account('gate'), [true, '']);
      await fs.rm(path.join(world.dir('gate'), '.credentials.json')); await fs.rm(path.join(bin, windows ? 'claude-gate.cmd' : 'claude-gate')); world.clock += MINUTE;
      assert.equal(pick(await usage.collect(), 'gate'), undefined); assert.deepEqual(await account('gate'), [false, '']);
    }

    { // A 429 on one profile only.
      const world = await fixture();
      await world.signIn(''); await world.signIn('busy');
      const usage = world.open(); await usage.collect();
      world.clock += 4 * MINUTE;
      world.replies['fake-login-busy'] = errorReply(429, '600'); world.replies['fake-login-default'] = usageReply(20);
      let result = await usage.collect();
      const busy = pick(result, 'busy');
      assert.deepEqual([busy.available, busy.stale, busy.reason, busy.shortWindow.usedPercent], [true, true, 'http-429', 10]);
      assert.equal(busy.updatedAt, new Date(world.clock - 4 * MINUTE).toISOString(), 'old values keep the time they were read');
      assert.deepEqual([pick(result, '').stale, result.shortWindow.usedPercent], [false, 20], 'the other profile is read as usual');
      world.replies['fake-login-busy'] = usageReply(30);
      const asked = () => world.calls.filter(token => token === 'fake-login-busy').length, before = asked();
      world.clock += 9 * MINUTE; await usage.collect();
      assert.equal(asked(), before, 'no request before Retry-After has passed');
      world.clock += 2 * MINUTE; result = await usage.collect();
      assert.deepEqual([asked(), pick(result, 'busy').stale, pick(result, 'busy').shortWindow.usedPercent], [before + 1, false, 30]);

      // The old values after a restart, while the endpoint is busy.
      await usage.saving;
      world.replies['fake-login-busy'] = errorReply(429);
      const restarted = pick(await world.open().collect(), 'busy');
      assert.deepEqual([restarted.available, restarted.stale, restarted.reason, restarted.shortWindow.usedPercent], [true, true, 'http-429', 30]);

      // Signed in to another account: the first account's values are gone.
      await world.signIn('busy', { token: 'fake-login-busy', account: 'person-other' });
      const other = pick(await world.open().collect(), 'busy');
      assert.deepEqual([other.available, other.shortWindow, other.reason], [false, null, 'http-429'], 'kept values of another account are not shown');
    }

    { // An account change while the app runs, on a profile that was just read.
      const world = await fixture();
      await world.signIn('');
      const usage = world.open(); await usage.collect();
      await world.signIn('', { token: 'fake-login-second', account: 'person-second' });
      world.replies['fake-login-second'] = errorReply(500);
      world.clock += MINUTE;
      const result = await usage.collect();
      assert.deepEqual([result.available, result.reason, result.profiles[0].shortWindow], [false, 'http-500', null]);
    }

    { // A login that does not name its account: new expiry times mean it may be another one.
      const world = await fixture(), unnamed = { account: '' };
      await world.signIn('', unnamed);
      const usage = world.open(); await usage.collect();
      world.clock += MINUTE;
      assert.equal((await usage.collect()).shortWindow.usedPercent, 10, 'the same login keeps its values');
      world.replies['fake-login-next'] = errorReply(500);
      await world.signIn('', { ...unnamed, token: 'fake-login-next' });
      world.clock += MINUTE;
      const result = await usage.collect();
      assert.deepEqual([result.available, result.reason], [false, 'http-500']);
    }

    { // The account key is slow on purpose: derived once per account, never on each check.
      const world = await fixture(), crypto = require('node:crypto'), { scrypt, scryptSync } = crypto;
      let derived = 0;
      crypto.scrypt = (...args) => { derived += 1; return scrypt(...args); };
      crypto.scryptSync = () => assert.fail('never on the main thread');
      try {
        await world.signIn('a', { account: 'person-kdf' }); await world.signIn('b', { account: 'person-kdf' });
        const usage = world.open();
        for (let round = 0; round < 4; round += 1) { await usage.collect(); world.clock += MINUTE; }
        assert.equal(derived, 1);
        await usage.saving;
        const kept = JSON.parse(await fs.readFile(world.cacheFile, 'utf8')).profiles[claudeProfileId(world.dir('a'))];
        assert.equal(kept.account, scryptSync('person-kdf:org', 'whitebox-claude-account', 16).toString('hex'));
      } finally { Object.assign(crypto, { scrypt, scryptSync }); }
    }

    { // An expired login: no request, own reason, picked up soon once Claude renews it.
      const world = await fixture();
      await world.signIn('idle', { expiresAt: world.clock + 5 * MINUTE });
      const usage = world.open(); await usage.collect();
      world.clock += 10 * MINUTE;
      let idle = pick(await usage.collect(), 'idle');
      assert.deepEqual([idle.available, idle.stale, idle.reason, idle.shortWindow.usedPercent, world.calls.length], [true, true, 'token-expired', 10, 1]);
      await world.signIn('idle', { token: 'fake-login-renewed' });
      world.replies['fake-login-renewed'] = usageReply(60);
      world.clock += MINUTE; idle = pick(await usage.collect(), 'idle');
      assert.deepEqual([idle.stale, idle.reason, idle.shortWindow.usedPercent], [false, '', 60]);
      // Refused by the server before its stored expiry.
      world.clock += 4 * MINUTE; world.replies['fake-login-renewed'] = errorReply(401);
      assert.equal(pick(await usage.collect(), 'idle').reason, 'token-expired');
      await world.signIn('idle', { token: 'fake-login-again' });
      world.clock += MINUTE; idle = pick(await usage.collect(), 'idle');
      assert.deepEqual([idle.reason, idle.shortWindow.usedPercent], ['', 10], 'a renewed login does not wait five minutes');
    }

    { // The login can no longer renew itself: signing in again is needed.
      const world = await fixture(), at = world.clock, MS = 1;
      const cases = {
        both: [{ expiresAt: at, refreshTokenExpiresAt: at }, 'login-required'],
        renewable: [{ expiresAt: at, refreshTokenExpiresAt: at + MS }, 'token-expired'],
        valid: [{ expiresAt: at + MS, refreshTokenExpiresAt: at }, ''],
        norefresh: [{ expiresAt: at, refreshToken: '' }, 'login-required'],
        gone: [{ expiresAt: at, refreshToken: undefined }, 'login-required'],
        validnorefresh: [{ expiresAt: at + MS, refreshToken: '' }, ''],
        older: [{ expiresAt: at }, 'token-expired'],
        refused: [{ refreshTokenExpiresAt: at + MINUTE }, 'token-expired'],
      };
      for (const [name, [login]] of Object.entries(cases)) await world.signIn(name, login);
      world.replies['fake-login-refused'] = errorReply(401);
      const result = await world.open().collect();
      for (const [name, [, reason]] of Object.entries(cases)) {
        assert.deepEqual([name, pick(result, name).reason, pick(result, name).loading], [name, reason, false]);
      }
      assert.deepEqual(world.calls.sort(), ['fake-login-refused', 'fake-login-valid', 'fake-login-validnorefresh'], 'an expired login is never sent');
      assert.equal(result.profilesLoading, false);
      assert(!JSON.stringify(result).includes('fake-login'));
    }

    { // Old values stay with it, even during a 429 wait, and signing in again clears it.
      const world = await fixture();
      await world.signIn('', { expiresAt: world.clock + 5 * MINUTE, refreshTokenExpiresAt: world.clock + 6 * MINUTE });
      const usage = world.open(); await usage.collect();
      world.clock += 4 * MINUTE; world.replies['fake-login-default'] = errorReply(429, '1200');
      assert.equal((await usage.collect()).reason, 'http-429');
      world.clock += 3 * MINUTE;
      const result = await usage.collect(), [profile] = result.profiles;
      assert.deepEqual([profile.available, profile.stale, profile.loading, profile.reason, profile.shortWindow.usedPercent], [true, true, false, 'login-required', 10]);
      assert.deepEqual([result.available, result.stale, result.reason], [true, true, 'login-required'], 'the old top-level fields say the same');
      await world.signIn('', { token: 'fake-login-again' });
      world.clock += MINUTE;
      assert.equal((await usage.collect()).reason, 'http-429', 'signing in clears the state; the same account still waits its turn');
      assert.equal(world.calls.length, 2);
      world.clock += 20 * MINUTE;
      const fresh = await usage.collect();
      assert.deepEqual([fresh.profiles[0].reason, fresh.stale, fresh.shortWindow.usedPercent], ['', undefined, 10]);
    }

    { // The login is gone but the folder still names its Claude account.
      const world = await fixture();
      const config = (name, value) => fs.writeFile(path.join(name ? world.dir(name) : world.home, '.claude.json'), JSON.stringify(value));
      const oauthAccount = name => ({ accountUuid: `person-${name}`, organizationUuid: 'org', organizationType: 'claude_max' });
      for (const name of ['', 'lost', 'emptied', 'out', 'key', 'console']) await world.signIn(name);
      await config('', { oauthAccount: oauthAccount('default') });
      for (const name of ['lost', 'emptied']) await config(name, { oauthAccount: oauthAccount(name) });
      await config('out', {});
      await config('key', { oauthAccount: oauthAccount('key'), primaryApiKey: 'fake-login-key' });
      await config('console', { oauthAccount: { ...oauthAccount('console'), organizationType: 'api' } });
      const usage = world.open(); await usage.collect();
      const file = name => path.join(world.dir(name), '.credentials.json');
      for (const name of ['', 'lost', 'out', 'key', 'console']) await fs.rm(file(name));
      await fs.writeFile(file('emptied'), JSON.stringify({ claudeAiOauth: { accessToken: '' }, mcpOAuth: {} }));
      world.clock += MINUTE;
      let result = await usage.collect();
      assert.deepEqual(names(result), ['', 'emptied', 'lost'], 'a logout and an API key account are not listed');
      for (const item of result.profiles) assert.deepEqual([item.reason, item.available, item.stale, item.loading, item.shortWindow.usedPercent], ['login-required', true, true, false, 10]);
      assert.equal(result.reason, 'login-required');
      await usage.saving;
      const restarted = pick(await world.open().collect(), 'lost');
      assert.deepEqual([restarted.reason, restarted.available, restarted.loading], ['login-required', true, false], 'also after a restart');
      await config('lost', { oauthAccount: oauthAccount('someone-else') });
      assert.equal(pick(await world.open().collect(), 'lost').available, false, 'not with the values of another account');
      await config('lost', { oauthAccount: oauthAccount('lost') });
      await world.signIn('lost'); await world.signIn('');
      world.clock += MINUTE; result = await usage.collect();
      assert.deepEqual([pick(result, 'lost').reason, result.stale], ['', undefined], 'signing in again clears it within a minute');
    }

    { // Unreadable login, failed request, and the file of an older version.
      const world = await fixture();
      await world.signIn(''); await world.signIn('broken');
      await fs.writeFile(path.join(world.dir('broken'), '.credentials.json'), '{"claudeAiOauth": fake-login');
      await fs.writeFile(world.cacheFile, JSON.stringify({ provider: 'claude', available: true, updatedAt: '2029-12-31T19:00:00Z', shortWindow: { usedPercent: 99 } }));
      world.replies['fake-login-default'] = () => { throw new Error('fake-login-default must not be repeated'); };
      const result = await world.open().collect();
      assert.deepEqual([pick(result, 'broken').available, pick(result, 'broken').reason], [false, 'credential-unreadable']);
      assert.deepEqual([result.available, result.reason], [false, 'request-failed'], 'values without a known account are not shown');
      assert(!JSON.stringify(result).includes('fake-login'), 'error text is not passed on');
    }

    { // A slow profile does not hold back the others; at most three requests at once.
      const world = await fixture();
      for (const name of ['', 'a', 'b', 'c', 'd', 'e']) await world.signIn(name);
      // Waits for what must happen, not for a time: a busy computer is slower.
      let release, overlap, active = 0, most = 0;
      const held = new Promise(resolve => { release = resolve; }), three = new Promise(resolve => { overlap = resolve; });
      const usage = world.open({ answerMs: 150, fetchImpl: async (url, { headers }) => {
        most = Math.max(most, ++active);
        if (active === 3) overlap();
        try {
          await three;
          // Time for a fourth request to start, if one could.
          await new Promise(resolve => setTimeout(resolve, 5));
          if (headers.authorization.endsWith('-a')) await held;
          return usageReply(10);
        } finally { active -= 1; }
      } });
      const until = async done => {
        for (const end = Date.now() + 20_000; ;) {
          const result = await usage.collect();
          if (done(result) || Date.now() > end) return result;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      };
      const others = result => result.profiles.filter(item => item.name !== 'a');
      let result = await until(value => others(value).length === 5 && others(value).every(item => !item.loading) && pick(value, 'a'));
      assert.deepEqual([pick(result, 'a').loading, pick(result, 'a').available, result.profilesLoading], [true, false, true]);
      assert.equal(others(result).length, 5); assert(others(result).every(item => item.available && !item.loading), 'the others are complete');
      assert.equal(most, 3);
      release();
      result = await until(value => !value.profilesLoading);
      assert.deepEqual([pick(result, 'a').loading, pick(result, 'a').available, result.profilesLoading], [false, true, false], 'it finishes in the background');
    }

    { // The macOS keychain: item names, and which one wins for the default profile.
      const dir = '/Users/someone/.claude', store = {}, asked = [];
      const keychain = async service => { asked.push(service); if (store[service] instanceof Error) throw store[service]; return store[service] || ''; };
      const read = () => readClaudeLogin({ dir, isDefault: true, home: path.join(root, 'none'), platform: 'darwin', keychain });
      const [plain, suffixed] = keychainServices(dir, true);
      assert.equal(plain, 'Claude Code-credentials'); assert.match(suffixed, /^Claude Code-credentials-[0-9a-f]{8}$/u);
      assert.deepEqual(keychainServices('/Users/someone/.claude-pb1', false).length, 1, 'another profile never reads the default item');
      assert.equal((await read()).status, 'missing');
      store[suffixed] = JSON.stringify({ claudeAiOauth: { accessToken: 'fake-suffixed' } });
      assert.equal((await read()).token, 'fake-suffixed');
      store[plain] = JSON.stringify({ claudeAiOauth: { accessToken: 'fake-plain' } });
      assert.equal((await read()).token, 'fake-plain', 'the plain item wins');
      store[plain] = new Error('locked');
      assert.equal((await read()).status, 'unreadable', 'a locked item is not replaced by another login');
      // A plan account whose item is not found under this folder's name is not
      // called signed out: the folder may have been given to Claude another way.
      const other = path.join(root, 'mac-other-spelling'); await fs.mkdir(other, { recursive: true });
      await fs.writeFile(path.join(other, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'acct-mac', organizationUuid: 'org-mac', organizationType: 'claude_max' } }));
      const missed = await readClaudeLogin({ dir: other, isDefault: false, home: path.join(root, 'none'), platform: 'darwin', keychain: async () => '' });
      assert.equal(missed.status, 'unreadable', 'a keychain miss on macOS is not a lost login');
      assert.equal((await readClaudeLogin({ dir: other, isDefault: false, home: path.join(root, 'none'), platform: 'linux' })).status, 'lost', 'without a credentials file elsewhere it still is');
    }

    { // Which profile a running Claude terminal uses.
      const world = await fixture();
      await world.signIn(''); await world.signIn('work');
      const start = Date.parse('2029-12-31T19:00:00Z'), session = extra => JSON.stringify({ pid: 301, kind: 'interactive', sessionId: '6a2a9d43-61a4-4d7e-9a3f-7c11c0f5b8a1', cwd: '/project', startedAt: start, status: 'idle', ...extra });
      for (const name of ['', 'work']) await fs.mkdir(path.join(world.dir(name), 'sessions'));
      await fs.writeFile(path.join(world.dir(''), 'sessions/301.json'), session({ startedAt: start - 60 * MINUTE }));
      const file = path.join(world.dir('work'), 'sessions/301.json');
      await fs.writeFile(file, session());
      const completion = new TerminalReviewCompletion({ claudeHomes: () => [world.dir(''), world.dir('work')], codexHome: path.join(world.home, '.codex') });
      const observe = async (provider, pid) => {
        const activity = new TerminalActivity({ completion, platform: 'win32' });
        const child = { provider, pid, ancestorPids: [300], startedAt: new Date(start).toISOString() };
        const seen = await activity.observe([{ id: 'one', creationId: 'c', pid: 300, provider }], new Map(), { available: true, processes: [child] });
        return seen.get('one');
      };
      assert.equal((await observe('claude', 301)).claudeProfileId, claudeProfileId(world.dir('work')), 'an ended process with the same pid in another folder is passed over');
      await fs.writeFile(file, '{');
      assert.equal((await observe('claude', 301)).claudeProfileId, claudeProfileId(world.dir('work')), 'a file being written does not lose the profile');
      assert.equal((await observe('claude', 302)).claudeProfileId, null, 'unknown is null, never the default profile');
      assert(!('claudeProfileId' in await observe('codex', 303)));
    }
    console.log('PASS Claude profile usage: per-profile login, limits, reasons, waits, saved values and terminal match');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
};

if (require.main === module) module.exports().catch(error => { console.error(error); process.exit(1); });
