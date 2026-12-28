'use strict';

const crypto = require('crypto');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { claudeHomes, claudeProfileId } = require('./claudeHomes');
const { ClaudeWrappers } = require('./claudeWrappers');
const { windowValue } = require('./usageWindow');

// The account usage endpoint answers 429 when it is asked often (Claude Code
// and status lines ask it too). A failed read keeps the last good values,
// marked stale, and the endpoint is not asked again until the wait is over.
const TTL_MS = 3 * 60_000;
const RETRY_MS = 5 * 60_000;
// Reading a login is a local check, so a renewed or new login shows up soon.
const LOCAL_MS = 30_000;
// How long a sign-in Whitebox opened a terminal for is looked out for.
const LOGIN_WAIT_MS = 15 * 60_000;
const ANSWER_MS = 900;
// The longest a chat waits to know whether an account is signed in.
const ACCOUNT_MS = 2_500;
const MAX_REQUESTS = 3;
const MAX_LOGIN_READS = 4;
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const KEYCHAIN_ITEM_NOT_FOUND = 44;

function limiter(max) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= max || !waiting.length) return;
    active += 1;
    const { task, resolve, reject } = waiting.shift();
    Promise.resolve().then(task).then(resolve, reject).finally(() => { active -= 1; next(); });
  };
  return task => new Promise((resolve, reject) => { waiting.push({ task, resolve, reject }); next(); });
}

function retryAfterMs(response, now) {
  const raw = response?.headers?.get?.('retry-after');
  const seconds = Number(raw);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw || '') - now;
  return Number.isFinite(ms) && ms > 0 ? Math.min(30 * 60_000, Math.max(60_000, ms)) : RETRY_MS;
}

function readKeychain(service) {
  return new Promise((resolve, reject) => {
    // The child's error text is dropped: only whether the item exists matters.
    execFile('security', ['find-generic-password', '-s', service, '-w'], { encoding: 'utf8', timeout: 3000, windowsHide: true }, (error, stdout) => {
      if (!error) resolve(String(stdout || '').trim());
      else if (error.code === KEYCHAIN_ITEM_NOT_FOUND) resolve('');
      else reject(new Error('keychain-unreadable'));
    });
  });
}

async function readFileOrEmpty(file) {
  try { return await fsp.readFile(file, 'utf8'); } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return '';
    throw new Error('file-unreadable');
  }
}

// The folder as Claude Code is given it, and as its keychain item is named after.
const claudeConfigDir = (dir, platform = process.platform) => platform === 'darwin' ? dir.normalize('NFC') : dir;

// Claude Code's own suffix for a folder's keychain item: made from the path only.
const folderSuffix = dir => crypto.createHash('sha256').update(claudeConfigDir(dir, 'darwin')).digest('hex').slice(0, 8);

// Claude Code names a folder's keychain item after the folder it was given in
// CLAUDE_CONFIG_DIR, and uses the plain name when that is not set. A plain
// `claude` is what the default profile means, so the plain item wins there.
function keychainServices(dir, isDefault) {
  const base = 'Claude Code-credentials';
  const suffixed = `${base}-${folderSuffix(dir)}`;
  return isDefault ? [base, suffixed] : [suffixed];
}

// The limits belong to an account in an organization. The saved values name it
// by this key only. It is slow to derive on purpose, so each account's key is
// made once, off the main thread, and remembered while the app runs.
const accountKeys = new Map();
async function accountKey(value) {
  if (!value?.accountUuid) return '';
  const account = `${value.accountUuid}:${value.organizationUuid || ''}`;
  if (!accountKeys.has(account)) {
    accountKeys.set(account, new Promise((resolve, reject) => {
      crypto.scrypt(account, 'whitebox-claude-account', 16, (error, key) => error ? reject(error) : resolve(key.toString('hex')));
    }));
    accountKeys.get(account).catch(() => accountKeys.delete(account));
  }
  return accountKeys.get(account);
}

// The account a folder was last signed in to. `/logout` removes it, so an
// account left without a login means the login was lost. That is only said of
// a Claude plan: an API key account has no such login to begin with.
async function folderAccount(dir, isDefault, home) {
  for (const file of [...(isDefault ? [path.join(home, '.claude.json')] : []), path.join(dir, '.claude.json')]) {
    try {
      const config = JSON.parse(await fsp.readFile(file, 'utf8')), account = await accountKey(config?.oauthAccount);
      if (account) return { account, plan: /^claude_/u.test(config.oauthAccount.organizationType || '') && !config.primaryApiKey };
    } catch { /* No readable account in this file. */ }
  }
  return { account: '', plan: false };
}

// Claude renews an expired access token with its refresh token. Without one,
// or once that has expired too, only signing in again helps. An older Claude
// does not store the second time: then it is not known, and not claimed.
function needsLogin(login, now) {
  if (!login.expiresAt || login.expiresAt > now) return false;
  return !login.renewable || Boolean(login.renewableUntil && login.renewableUntil <= now);
}

// Reads a profile's own login and never changes it. An item can exist with no
// Claude login in it (it also holds MCP logins); that is not signed in.
async function readClaudeLogin({ dir, isDefault, home, platform = process.platform, keychain = readKeychain }) {
  const sources = [
    ...(platform === 'darwin' ? keychainServices(dir, isDefault).map(service => () => keychain(service)) : []),
    () => readFileOrEmpty(path.join(dir, '.credentials.json')),
  ];
  let unreadable = false;
  for (const read of sources) {
    let login;
    try {
      const raw = await read();
      if (!raw) continue;
      login = JSON.parse(raw)?.claudeAiOauth;
    } catch { unreadable = true; break; }
    if (typeof login?.accessToken !== 'string' || !login.accessToken) continue;
    return { status: 'ok', token: login.accessToken, expiresAt: Number(login.expiresAt) || 0,
      // Only whether there is a refresh token, never the token.
      renewable: Boolean(login.refreshToken), renewableUntil: Number(login.refreshTokenExpiresAt) || 0,
      account: await accountKey(login) || (await folderAccount(dir, isDefault, home)).account };
  }
  const { account, plan } = await folderAccount(dir, isDefault, home);
  if (unreadable) return { status: 'unreadable', account };
  // On macOS the item is looked up by a name made from the folder as Claude
  // Code was given it. Another spelling of the same folder (a trailing slash,
  // a link, a copied folder) names another item, so a miss there is not proof
  // that the login was lost: it is said only where the login is a file.
  if (plan && platform === 'darwin') return { status: 'unreadable', account };
  return plan ? { status: 'lost', account } : { status: 'missing' };
}

async function requestUsage(token, fetchImpl, now) {
  try {
    const response = await fetchImpl(USAGE_URL, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401) return { reason: 'token-expired', rejected: true, wait: RETRY_MS };
    if (!response.ok) return { reason: `http-${response.status}`, wait: response.status === 429 ? retryAfterMs(response, now()) : RETRY_MS };
    const usage = await response.json();
    return { reason: '', wait: TTL_MS, values: {
      shortWindow: windowValue('5시간 한도', usage?.five_hour?.utilization, usage?.five_hour?.resets_at, 300),
      weekly: windowValue('주간 한도', usage?.seven_day?.utilization, usage?.seven_day?.resets_at, 10080),
      modelWindow: windowValue('Sonnet 주간 한도', usage?.seven_day_sonnet?.utilization, usage?.seven_day_sonnet?.resets_at, 10080),
      updatedAt: new Date(now()).toISOString(),
    } };
  } catch {
    return { reason: 'request-failed', wait: RETRY_MS };
  }
}

function profileName(dir, isDefault) {
  return isDefault ? '' : path.basename(dir).replace(/^\.claude-/u, '');
}

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// The 5-hour and weekly limits of every Claude profile on this computer. Each
// profile has its own values, reason and waits, so one that is slow, busy or
// signed out changes nothing for the others.
class ClaudeProfileUsage {
  constructor({ home = os.homedir(), env = process.env, cacheFile = '', fetchImpl = (...args) => fetch(...args), readLogin = readClaudeLogin,
    now = Date.now, answerMs = ANSWER_MS, shellPath, wrappers = new ClaudeWrappers({ home, env, shellPath, now }) } = {}) {
    Object.assign(this, { home: path.resolve(home), env, cacheFile, fetchImpl, readLogin, now, answerMs, wrappers });
    this.states = new Map();
    this.request = limiter(MAX_REQUESTS);
    this.loginRead = limiter(MAX_LOGIN_READS);
    this.saved = null;
    this.saving = Promise.resolve();
  }

  // Folders are looked up on every call, so a new profile appears by itself.
  profiles() {
    const standard = path.join(this.home, '.claude');
    return claudeHomes({ home: this.home, env: this.env }).map(dir => {
      const isDefault = dir === standard, id = claudeProfileId(dir);
      if (!this.states.has(id)) this.states.set(id, { login: '', wrapper: null, account: '', dates: '', good: null, last: null, needsLogin: false, loginUntil: 0, checkAt: 0, requestAt: 0, running: null });
      return { id, dir, isDefault, name: profileName(dir, isDefault), state: this.states.get(id),
        folder: dir.startsWith(this.home + path.sep) ? `~${dir.slice(this.home.length)}` : dir };
    }).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || byName.compare(a.name, b.name));
  }

  // Good values are kept in a file too, so an app that starts while a profile
  // cannot be read still shows them with their age. The file of older versions
  // does not say whose values it holds, so it is not used.
  loadSaved() {
    this.saved ||= (async () => {
      try {
        const file = JSON.parse(await fsp.readFile(this.cacheFile, 'utf8'));
        if (file?.version === 2 && file.profiles && typeof file.profiles === 'object') return file.profiles;
      } catch { /* Nothing kept yet. */ }
      return {};
    })();
    return this.saved;
  }

  save(id, state) {
    if (!this.cacheFile || !state.account) return;
    const entry = { account: state.account, values: state.good };
    this.saving = this.saving.then(async () => {
      const profiles = await this.loadSaved();
      profiles[id] = entry;
      for (const key of Object.keys(profiles)) if (!this.states.has(key)) delete profiles[key];
      await fsp.writeFile(`${this.cacheFile}.tmp`, JSON.stringify({ version: 2, profiles }), { mode: 0o600 });
      await fsp.rename(`${this.cacheFile}.tmp`, this.cacheFile);
    }).catch(() => { /* Best effort. */ });
  }

  // Another account's values must not stay under this folder. When neither
  // login names its account, a changed login is treated as another account.
  async useAccount(id, state, account, dates) {
    const changed = state.account && account ? state.account !== account : Boolean(state.dates && dates && state.dates !== dates);
    if (changed) Object.assign(state, { good: null, last: null, requestAt: 0, account: '' });
    if (account) state.account = account;
    if (state.good || !state.account) return;
    const kept = (await this.loadSaved())[id];
    if (kept?.account === state.account && Number.isFinite(Date.parse(kept.values?.updatedAt))) state.good = kept.values;
  }

  async check({ id, dir, isDefault, state }) {
    const login = await this.loginRead(() => this.readLogin({ dir, isDefault, home: this.home }));
    // No Claude login of its own: a command of the person's own may bring one
    // (src/claudeWrappers.js). Its limits are not known here and not asked for.
    // A folder with a login runs on that login, whatever commands there are.
    const wrapper = login.status === 'missing' || login.status === 'unreadable' && !login.account ? await this.wrappers.find(dir) : null;
    state.wrapper = wrapper;
    if (wrapper) { Object.assign(state, { login: 'wrapper', needsLogin: false }); return; }
    if (login.status === 'missing') { state.login = 'missing'; return; }
    // A renewed or new login has new expiry times; nothing of the token is kept.
    const dates = login.status === 'ok' ? `${login.expiresAt}:${login.renewableUntil}` : '';
    await this.useAccount(id, state, login.account, dates);
    const renewed = Boolean(dates && state.dates && dates !== state.dates);
    if (dates) state.dates = dates;
    state.login = 'present';
    // Known without asking, so it does not wait for the next request. What the
    // last request said is kept: its wait still holds after signing in again.
    state.needsLogin = login.status === 'lost' || (login.status === 'ok' && needsLogin(login, this.now()));
    if (state.needsLogin) return;
    // A login renewed after it was refused is worth asking with at once.
    if (renewed && state.last?.rejected) state.requestAt = 0;
    if (state.last && this.now() < state.requestAt) return;
    if (login.status !== 'ok') { state.last = { reason: 'credential-unreadable' }; return; }
    // Claude renews the token itself when the profile is used. Renewing it
    // here could sign the user out of that profile.
    if (login.expiresAt && login.expiresAt <= this.now()) { state.last = { reason: 'token-expired' }; return; }
    const { values, wait, ...last } = await this.request(() => requestUsage(login.token, this.fetchImpl, this.now));
    state.requestAt = this.now() + wait;
    state.last = last;
    if (values) { state.good = values; this.save(id, state); }
  }

  refresh(profile) {
    const { state } = profile;
    if (state.running) return state.running;
    if (this.now() < state.checkAt) return null;
    state.running = this.check(profile)
      .catch(() => { state.login ||= 'present'; state.last = { reason: 'request-failed' }; })
      .finally(() => {
        state.running = null;
        // While a sign-in is under way its end shows on the very next call.
        state.checkAt = state.needsLogin && this.now() < state.loginUntil ? 0 : this.now() + LOCAL_MS;
      });
    return state.running;
  }

  // One profile and whether Claude can run on it: null when its folder is gone.
  // A login that could not be read is not called signed out. `wrapper` is there for
  // a profile that runs through a command of its own (ClaudeWrappers.find()).
  async account(id) {
    const profile = this.profiles().find(item => item.id === id);
    if (!profile) return null;
    const { state } = profile, looking = state.running || this.refresh(profile);
    // The login is read first and its limits after it: only the login matters here.
    let timer;
    if (looking) await Promise.race([looking, new Promise(resolve => { timer = setTimeout(resolve, ACCOUNT_MS); })]);
    clearTimeout(timer);
    // Without that command it would come up signed out, so here the answer is waited for.
    if (!state.login && this.wrappers.near(profile.dir)) await looking;
    return { id, dir: profile.dir, isDefault: profile.isDefault, name: profile.name, signedIn: state.login !== 'missing' && !state.needsLogin,
      ...(state.wrapper ? { wrapper: state.wrapper } : {}) };
  }

  // The folder of a profile that needs signing in again, as its login is now.
  async loginProfile(id) {
    const profile = this.profiles().find(item => item.id === id);
    if (!profile) throw new Error('이 Claude 프로필을 찾지 못했어요. 목록을 다시 확인해 주세요.');
    const { state } = profile;
    await state.running;
    state.checkAt = 0;
    await this.refresh(profile);
    if (!state.needsLogin) throw new Error('이 프로필은 지금 다시 로그인하지 않아도 돼요.');
    return { id, dir: profile.dir, isDefault: profile.isDefault };
  }

  expectLogin(id) {
    const state = this.states.get(id);
    if (state) Object.assign(state, { loginUntil: this.now() + LOGIN_WAIT_MS, checkAt: 0 });
  }

  async collect() {
    const profiles = this.profiles();
    const running = profiles.map(profile => this.refresh(profile)).filter(Boolean);
    if (running.length) {
      let timer;
      await Promise.race([Promise.all(running), new Promise(resolve => { timer = setTimeout(resolve, this.answerMs); })]);
      clearTimeout(timer);
    }
    return this.snapshot(profiles);
  }

  snapshot(profiles) {
    const listed = profiles.filter(({ state }) => ['present', 'wrapper'].includes(state.login)).map(({ id, name, folder, isDefault, state }) => {
      // It can be used, but what is left of its limits is not to be told.
      if (state.login === 'wrapper') return { id, name, folder, isDefault, available: false, loading: false, stale: false, reason: 'limits-unknown', updatedAt: '', shortWindow: null, weekly: null };
      const { good } = state, last = state.needsLogin ? { reason: 'login-required' } : state.last;
      return { id, name, folder, isDefault, available: Boolean(good), loading: !last, stale: Boolean(good) && (!last || Boolean(last.reason)),
        reason: last?.reason || '', updatedAt: good?.updatedAt || '', shortWindow: good?.shortWindow || null, weekly: good?.weekly || null };
    });
    const standard = profiles.find(profile => profile.isDefault);
    const shown = listed.find(profile => profile.isDefault);
    const base = { provider: 'claude', source: 'anthropic-oauth' };
    // The fields callers used before there were profiles: the default profile.
    const current = !shown ? { ...base, available: false, reason: standard.state.login === 'missing' ? 'not-signed-in' : 'loading' }
      : !shown.available ? { ...base, available: false, reason: shown.reason || 'loading' }
        : { ...base, available: true, plan: '', shortWindow: shown.shortWindow, weekly: shown.weekly, modelWindow: standard.state.good.modelWindow || null,
          updatedAt: shown.updatedAt, ...(shown.stale ? { stale: true, reason: shown.reason } : {}) };
    // A folder whose login is still being looked up is not listed yet.
    return { ...current, profiles: listed, profilesLoading: listed.some(profile => profile.loading) || profiles.some(({ state }) => !state.login) };
  }
}

module.exports = { ClaudeProfileUsage, readClaudeLogin, keychainServices, claudeConfigDir };
