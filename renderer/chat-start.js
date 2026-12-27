'use strict';
// The new-chat start screen: where a chat begins when no AI terminal is on
// screen. It asks for the first message, which AI (Claude or Codex) with which
// model and options, and which folder; the workspace then opens a terminal with that AI and shows it as a
// chat in the same place (terminal-chat.js).
window.WhiteboxChatStart = function createChatStart(context) {
  const { api, t, esc, icon } = context;
  const PROVIDERS = [['claude', 'Claude'], ['codex', 'Codex']];
  const RECHECK_MS = 10000;
  const kit = window.WhiteboxChatComposer({ api, t, esc }), parts = window.WhiteboxChatControls({ t, esc }), accounts = window.WhiteboxChatAccounts({ t });
  const { now } = parts;
  let known = null, checkedAt = 0, checking = false, sending = false;
  let picked = 'claude', folderKey = '';
  let models = {}; // provider -> the model id chosen last; none = the AI's own default
  let account = ''; // the Claude account chosen last; accounts.forNewChat() says which one is used
  let knownFor = ''; // the Claude account the lists in `known` are for
  let options = {}; // provider -> { effort, ultracode, codeMode } chosen last
  // Speeds that use more are for the next message only: provider -> { speed, model },
  // `model` being the one picked before Claude's Fast took its own. Never saved.
  let faster = {};

  const node = document.createElement('section');
  node.className = 'wb-chat wb-chat-start';
  // Korean source words: mount translates them, and relabel() again when the language changes.
  window.WhiteboxWorkspaceI18n.mount(node)([`<div class="wb-start-body"><h2>무엇을 할까요?</h2>
    <div class="wb-start-providers" role="radiogroup" aria-label="AI 고르기">${PROVIDERS.map(([id, name]) => `<label data-start-provider="${id}"><input type="radio" name="wbStartProvider" value="${id}"><span>${window.WhiteboxProviderLogo(id)}${name}</span></label>`).join('')}</div>
    <p class="wb-start-note" role="status" hidden></p>
    <p class="wb-start-error" role="alert" hidden></p>
    ${kit.html({ placeholder: '첫 메시지를 써 주세요', tools: parts.html('codeMode', parts.ICONS.code, false), actions: parts.rowHtml() })}
    <p class="wb-start-cost" role="status" hidden></p>
    ${parts.html('folder', icon('folder'))}</div>
    <div class="wb-chat-log" role="log" aria-live="polite" hidden></div>`]);
  const $ = selector => node.querySelector(selector);
  const body = $('.wb-start-body'), log = $('.wb-chat-log'), note = $('.wb-start-note'), error = $('.wb-start-error'), cost = $('.wb-start-cost');
  const nameOf = id => PROVIDERS.find(item => item[0] === id)?.[1] || '';
  const composer = kit.attach({ node, submit, report: showError });

  // `say`: the words, or a function that says them in the language of the moment.
  let said = '';
  function showError(say) { said = say || ''; drawError(); }
  function drawError() { const text = typeof said === 'function' ? said() : said; error.textContent = text; error.hidden = !text; }
  const missing = id => known?.[id]?.available === false;
  // The last choice is kept even while that AI is missing; the other one is used meanwhile.
  function current() { return missing(picked) ? PROVIDERS.map(item => item[0]).find(id => !missing(id)) || '' : picked; }

  const modelsOf = id => (Array.isArray(known?.[id]?.models) ? known[id].models : []).filter(item => item && typeof item.id === 'string' && item.id);
  // The model a start uses. A remembered one that the AI no longer offers is the default;
  // with no list to compare with, it is still the person's choice.
  function modelFor(id) {
    const value = models[id] || '', list = modelsOf(id);
    return list.length && (value === usual(id).id || !list.some(item => item.id === value)) ? '' : value;
  }
  // The AI's own default: its name, and its row in the list ('' when it is not one of them).
  function usual(id) {
    const { id: row, label } = known?.[id]?.defaultModel || {};
    return { id: typeof row === 'string' ? row : '', label: typeof label === 'string' ? label : '' };
  }
  const modelName = (id, value) => value ? modelsOf(id).find(item => item.id === value)?.label || value : usual(id).label || t('기본 모델');
  // What that model can do: its reasoning levels and its speeds beside the standard one.
  function abilities(id, model = modelFor(id)) {
    const entry = (model ? modelsOf(id).find(item => item.id === model) : known?.[id]) || {};
    return { ...parts.abilities(entry), codeMode: known?.[id]?.codeMode === true };
  }
  // Everything a start asks for beside the AI: only what this AI and model have now
  // (main refuses anything else), so a remembered choice can wait without being sent.
  function choiceFor(id) {
    const model = modelFor(id), has = abilities(id, model), saved = options[id] || {}, wanted = faster[id]?.speed || '';
    return { model, effort: has.efforts.includes(saved.effort) && saved.effort !== has.defaultEffort ? saved.effort : '', ultracode: Boolean(has.ultracode && saved.ultracode), speed: has.speeds.some(item => item.id === wanted) ? wanted : '', codeMode: Boolean(has.codeMode && saved.codeMode) };
  }
  function keep(id, { model, speed, ...rest }) {
    models = { ...models, [id]: model }; options = { ...options, [id]: rest };
    faster = { ...faster, [id]: speed ? { ...faster[id], speed } : null };
    savePicked();
  }
  // The model Fast took is not the one to come back to.
  function savePicked() { context.savePicked(picked, Object.fromEntries(Object.entries(models).map(([id, model]) => [id, faster[id]?.model ?? model])), options, account); }
  const accountFor = id => id === 'claude' ? accounts.forNewChat(account) : '';
  // A signed-out account opens its sign-in instead of being chosen.
  function pickAccount(id) {
    const item = accounts.find(id);
    if (accounts.signedOut(item)) { Promise.resolve(context.signIn(id, item.name || '')).catch(failure => showError(String(failure.message || failure))); return; }
    account = id; savePicked(); draw(); check();
  }
  // Fast is turned off, or its message is on its way: the next one asks for its speed again.
  function forgetSpeed(id) {
    if (faster[id]?.model !== undefined) models = { ...models, [id]: faster[id].model };
    faster = { ...faster, [id]: null };
  }
  // A new model keeps only the level and speed it has itself; those left behind do not come back.
  function change(name, value) {
    const id = current();
    if (name === 'model') { models = { ...models, [id]: value }; if (faster[id]) faster = { ...faster, [id]: { speed: faster[id].speed } }; keep(id, choiceFor(id)); }
    else keep(id, { ...choiceFor(id), [name]: value });
    draw();
  }
  // Claude's Fast runs on some models only: the picked one, or else the first of those, as Claude's own /fast does.
  function fastWay(id) {
    const own = abilities(id).speeds[0], model = own ? null : modelsOf(id).find(item => abilities(id, item.id).speeds.length);
    return { model, speed: own || model && abilities(id, model.id).speeds[0] };
  }
  function turnFastOn() {
    const id = current(), { model, speed } = fastWay(id);
    if (!speed) return;
    if (model) { faster = { ...faster, [id]: { speed: speed.id, model: modelFor(id) } }; models = { ...models, [id]: model.id }; }
    change('speed', speed.id);
  }
  // Money beside the plan, in the same words before it is turned on and after.
  const fastCost = speed => speed.runsOn ? t('Fast는 {model}로 실행되고, 요금제와 별도로 추가 사용량 요금이 들어요.').replace('{model}', speed.runsOn) : t('Fast는 요금제와 별도로 추가 사용량 요금이 들어요.');

  const MENUS = {
    account: () => ({ label: t('Claude 계정'), value: accountFor('claude'), rows: accounts.rows(), pick: pickAccount }),
    model(page) {
      const id = current(), value = modelFor(id), list = modelsOf(id);
      const own = usual(id), first = { id: '', name: own.label || t('기본 모델'), ...(own.label ? { tag: t('기본') } : {}) };
      // The default stands at its own place in the list, once.
      const rows = [...(page || list.some(item => item.id === own.id) ? [] : [first]), ...parts.modelRows(list, value, page, item => item.id === own.id ? first : { id: item.id, name: item.label || item.id })];
      if (value && !list.length) rows.push({ id: value, name: value });
      return { label: t('모델'), value, rows, note: list.length ? '' : t(checking || !known ? '모델 목록을 불러오는 중…' : '모델 목록을 불러오지 못했어요.'), pick: next => change('model', next) };
    },
    effort() {
      const id = current(), has = abilities(id);
      const { effort, ultracode } = choiceFor(id);
      return { label: t('추론 강도'), value: effort, rows: [...parts.effortRows(has), ...(has.ultracode ? [parts.ultracodeRow(ultracode)] : [])],
        pick: next => next === 'ultracode' ? change('ultracode', !choiceFor(id).ultracode) : change('effort', next) };
    },
    speed() {
      const id = current();
      return { label: t('속도'), value: choiceFor(id).speed, pick: next => change('speed', next), rows: parts.speedRows(abilities(id).speeds) };
    },
    // Turning it on costs money, so it is said and asked first, as in a running chat.
    fast() {
      const { speed } = fastWay(current());
      return { label: 'Fast', value: null, rows: speed ? [{ id: speed.id, name: t('Fast 켜기'), note: speed.extraCost ? fastCost(speed) : '', action: true }] : [], pick: turnFastOn };
    },
    folder() {
      return { label: t('작업 폴더'), value: folderKey, pick: pickFolder,
        rows: [...context.folders().map(item => ({ id: item.id, name: item.name, note: item.cwd, path: true })), { id: '+', name: t('다른 폴더 고르기…'), divided: true }] };
    },
  };
  const controls = parts.attach({ node, input: composer.input, menus: MENUS, press(name) {
    if (name === 'fast' && choiceFor(current()).speed) { forgetSpeed(current()); savePicked(); draw(); } // Off at once; on opens its menu.
    else if (name === 'codeMode') change('codeMode', !choiceFor(current()).codeMode);
    else return false;
    return true;
  } });
  node.addEventListener('scroll', controls.close);

  function drawControls() {
    const id = current(), choice = choiceFor(id), has = abilities(id), speed = has.speeds.find(item => item.id === choice.speed);
    // Fast runs on a model of its own, whatever was picked.
    const model = speed?.runsOn || modelName(id, choice.model), effort = choice.effort || has.defaultEffort;
    const used = accountFor(id);
    controls.draw('account', { shown: Boolean(used), text: accounts.nameOf(used), title: now(t('Claude 계정'), accounts.nameOf(used)) });
    controls.draw('model', { shown: Boolean(id), text: model, title: now(t('모델'), model), changed: Boolean(choice.model) });
    controls.draw('effort', { ...parts.effortLook(effort, choice.ultracode), shown: has.efforts.length > 0, ...(effort || choice.ultracode ? {} : { title: now(t('추론 강도'), t('기본')) }), changed: Boolean(choice.effort || choice.ultracode) });
    // Claude has one fast mode, on or off; Codex lists its speeds.
    controls.draw('fast', { shown: id === 'claude' && modelsOf(id).some(item => abilities(id, item.id).speeds.length), text: 'Fast', title: now('Fast', t(speed ? '켜짐' : '꺼짐')), costly: Boolean(speed) });
    controls.draw('speed', { shown: id !== 'claude' && has.speeds.length > 0, text: speed ? speed.label || speed.id : t('속도'), title: now(t('속도'), speed ? speed.label || speed.id : t('표준')), costly: Boolean(speed) });
    controls.draw('codeMode', { shown: has.codeMode, text: t('코드 모드'), title: `${t('코드 모드')} (${t('실험 기능')}) · ${t('Claude가 코드를 써서 여러 작업을 한 번에 처리해요.')}`, changed: choice.codeMode });
    // Money beside the plan is said on the screen itself, not only in a menu.
    cost.hidden = !speed?.extraCost;
    cost.textContent = cost.hidden ? '' : fastCost(speed);
    controls.redraw();
  }

  function draw() {
    const chosen = current();
    node.setAttribute('aria-label', t('새 채팅'));
    for (const [id, name] of PROVIDERS) {
      const label = $(`[data-start-provider="${id}"]`), input = label.querySelector('input');
      input.disabled = missing(id) || sending; input.checked = id === chosen;
      label.title = missing(id) ? reason(id, name) : name;
    }
    const lines = PROVIDERS.filter(([id]) => missing(id)).map(([id, name]) => reason(id, name));
    note.hidden = !lines.length;
    const html = `${lines.map(line => `<span>${esc(line)}</span>`).join('')}<button type="button" data-start-recheck${checking ? ' disabled' : ''}>${esc(t('다시 확인'))}</button>`;
    if (note.dataset.html !== html) { note.innerHTML = html; note.dataset.html = html; }
    $('.wb-chat-send').disabled = !chosen || sending;
    drawControls();
  }
  function reason(id, name) {
    return t(known[id].reason === 'hidden' ? '설정에서 {ai}를 숨겨 두었어요.' : '{ai}가 설치되어 있지 않아요.').replace('{ai}', name);
  }
  function drawFolders() {
    const list = context.folders();
    if (!list.some(item => item.id === folderKey)) folderKey = list[0]?.id || '';
    const { name = '', cwd = '' } = list.find(item => item.id === folderKey) || {};
    controls.draw('folder', { text: name, title: now(t('작업 폴더'), cwd || name) });
  }
  function pickFolder(id) {
    if (id !== '+') { folderKey = id; context.folderPicked(id); drawFolders(); composer.input.focus(); return; }
    Promise.resolve(context.addFolder()).then(found => { if (found) folderKey = found; drawFolders(); composer.input.focus(); }).catch(failure => showError(String(failure.message || failure)));
  }
  // Which AIs this computer can run (the login shell's PATH, read by main). An unanswered check never blocks a start:
  // main says so itself when the AI is missing.
  // Claude's models and options are those of the account in use.
  async function check(force = false) {
    const used = accountFor('claude');
    if (checking || !force && used === knownFor && Date.now() - checkedAt < RECHECK_MS) return;
    checking = true; draw();
    try {
      const result = await api.terminalCollaboration({ operation: 'chat-providers', ...(force ? { refresh: true } : {}), ...(used ? { account: used } : {}) });
      if (Array.isArray(result?.providers)) known = Object.fromEntries(result.providers.map(item => [item.id, item]));
    } catch (failure) { console.warn('chat-start providers:', failure); }
    checking = false; checkedAt = Date.now(); knownFor = used; draw();
    // Another account was chosen meanwhile.
    if (accountFor('claude') !== used) await check();
  }

  const preparing = provider => t('{ai} 준비 중…').replace('{ai}', nameOf(provider));
  // The language changed, on screen or while this screen is put away: every word again,
  // around the typed text, the files, the choices and an open menu.
  function relabel() {
    window.WhiteboxWorkspaceI18n.translate(node);
    composer.relabel(); drawFolders(); draw(); drawError();
    if (!log.hidden) log.querySelector('.wb-chat-status').textContent = preparing(log.dataset.provider);
  }
  window.addEventListener('whitebox:locale-changed', relabel);

  async function submit() {
    const provider = current(), files = composer.files(), text = composer.text();
    if (sending || !provider || !text && !files.length) return;
    sending = true; showError(''); draw();
    // The choices are checked against the lists of the account it goes to.
    const used = accountFor(provider);
    if (used && used !== knownFor) await check();
    let message = text;
    try {
      if (files.length) message = [text, ...await composer.savedPaths()].filter(Boolean).join('\n');
    } catch (failure) {
      sending = false; draw(); showError(() => `${t('첨부한 파일을 저장하지 못했어요')}: ${failure.message || failure}`); return;
    }
    if (message.length > 60000) { sending = false; draw(); showError(() => t('메시지가 너무 길어요. 60000자 이하로 나눠 보내 주세요.')); return; }
    // The person's words and files are kept until the AI has them.
    const draft = { provider, ...(used ? { account: used } : {}), choice: choiceFor(provider), message, text, files, folder: folderKey };
    const written = composer.input.getBoundingClientRect();
    controls.close(); composer.clearText(); composer.clearFiles();
    log.innerHTML = `<div class="wb-chat-column"><div class="wb-chat-msg is-user is-pending" data-state="starting"><div class="wb-chat-bubble">${esc(message).replace(/\n/gu, '<br>')}</div><div class="wb-chat-status">${esc(preparing(provider))}</div></div></div>`;
    // The box stays where it is, out of use, until the chat is there: the workspace then
    // moves it and the message on to their places in it (workspace-motion.js, WS-24).
    log.dataset.provider = provider; body.inert = true; node.classList.add('is-sending'); log.hidden = false;
    const bubble = log.querySelector('.wb-chat-bubble').getBoundingClientRect();
    window.WhiteboxMotion?.play(log, [{ translate: `${written.left - bubble.left}px ${written.top - bubble.top}px` }, { translate: '0px 0px' }], { duration: 'slow', easing: 'move' });
    let failed = false;
    try { await context.start(draft); forgetSpeed(provider); }
    catch (failure) { failed = true; giveBack(draft, failure.say || String(failure.message || failure)); }
    finally { sending = false; body.inert = false; node.classList.remove('is-sending'); log.hidden = true; log.innerHTML = ''; draw(); }
    // Hiding the box took its focus: back to the words that came back, unless the person went elsewhere.
    if (failed && node.isConnected && document.activeElement === document.body) composer.input.focus({ preventScroll: true });
  }
  // A start that failed: the words and files come back, with the reason. So do its AI,
  // model and options, unless another message is being written here already.
  function giveBack(draft, message) {
    if (draft.choice && !composer.text() && !composer.files().length) {
      const { model = '', effort = '', ultracode = false, speed = '', codeMode = false } = draft.choice, sent = { model, effort, ultracode, speed, codeMode }, before = modelFor(draft.provider);
      if (draft.provider !== current()) picked = draft.provider;
      if (draft.account && draft.account !== accountFor('claude')) { account = draft.account; check(); }
      if (speed && before !== model && !faster[draft.provider]) faster = { ...faster, [draft.provider]: { speed, model: before } };
      if (JSON.stringify(sent) !== JSON.stringify(choiceFor(draft.provider))) keep(draft.provider, sent);
      else savePicked();
      draw();
    }
    composer.restoreText(draft.text); composer.restoreFiles(draft.files || []);
    showError(message);
  }

  node.addEventListener('change', event => {
    if (event.target.name === 'wbStartProvider') {
      const absent = [...node.querySelectorAll('[data-chat-control][hidden]')];
      picked = event.target.value; savePicked(); draw(); composer.input.focus();
      for (const button of absent) if (!button.hidden) window.WhiteboxMotion?.enter(button, { from: 'none' });
    }
  });
  node.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing && !sending) context.leave(); });
  node.addEventListener('click', event => { if (event.target.closest('[data-start-recheck]')) check(true); });
  window.addEventListener('focus', () => { if (node.isConnected) { window.WhiteboxUsage.refresh(api); check(); } });
  // The accounts are read after the screen is up, and change with a sign-in or in Settings.
  window.WhiteboxUsage.subscribe(() => {
    if (!node.isConnected) return;
    // Some logins are still being read.
    if (window.WhiteboxUsage.data()?.providers?.claude?.profilesLoading) setTimeout(() => { if (node.isConnected) window.WhiteboxUsage.refresh(api); }, 2100);
    draw(); controls.redraw(); if (accountFor('claude') !== knownFor) check();
  });

  return {
    node, giveBack, showError,
    sending: () => sending,
    pickedProvider: () => picked,
    setPicked(value, saved, savedOptions, savedAccount = '') {
      account = typeof savedAccount === 'string' ? savedAccount : '';
      if (PROVIDERS.some(item => item[0] === value)) picked = value;
      models = Object.fromEntries(PROVIDERS.map(([id]) => [id, saved?.[id]]).filter(([, model]) => typeof model === 'string' && model));
      options = Object.fromEntries(PROVIDERS.map(([id]) => [id, savedOptions?.[id]]).filter(([, item]) => item && typeof item === 'object')
        .map(([id, item]) => [id, { effort: typeof item.effort === 'string' ? item.effort : '', ultracode: item.ultracode === true, codeMode: item.codeMode === true }]));
      draw();
    },
    // Drawn into the canvas; the typed text stays between showings.
    show(folderId) { if (folderId) folderKey = folderId; drawFolders(); window.WhiteboxUsage.refresh(api); draw(); check(); },
    focus() { requestAnimationFrame(() => { if (node.isConnected && !sending) composer.input.focus({ preventScroll: true }); }); },
  };
};
