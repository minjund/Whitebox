'use strict';

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const runFile = promisify(execFile);
const { ReviewEvidenceIndex } = require('./terminalReviewEvidence');
const { selectRefined } = require('./terminalReviewSelectionCoverage');
const MAX_READ = 2 * 1024 * 1024;
// How much of a log's end the first read covers, and the slice it is read in.
const FIRST_READ = 32 * 1024 * 1024;
const READ_SLICE = 1024 * 1024;
const { addCall, addResult, toolEvidence } = require('./terminalReviewTools');
const { archiveRequest, recordAnswer, reviewContext, assistantUpdates } = require('./terminalReviewContext');
const { acknowledgement } = require('./terminalReviewPolicy');
const { bounded } = require('./terminalReviewBudget');
const { detachedPrefix } = require('./detachedString');
const { observeClaudeUsage, observeCodexUsage, tokenUsage, contextUsage, limitUsage } = require('./terminalTokenUsage');
const { isNonTaskRequest, readableRequest } = require('./terminalReviewTurns');
const { hasPlan, withoutPlanTags } = require('./codexPlan');
const { currentProgress, turnStats, observeNotice } = require('./terminalProgress');
const { cachedClaudeHomes, claudeProfileId } = require('./claudeHomes');
const { runningTranscript } = require('./claudeTranscripts');
const uuid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value || '');
const textContent = value => typeof value === 'string' ? value : Array.isArray(value)
  ? value.filter(item => ['text', 'input_text', 'output_text'].includes(item?.type)).map(item => String(item.text || '')).join('\n') : '';

// The model and effort of the latest reply, shown beside the connection.
function observeRunSettings(state, model, effort) {
  if (typeof model === 'string' && model && !model.startsWith('<')) state.model = model.slice(0, 80);
  if (typeof effort === 'string' && /^[a-z]{2,12}$/u.test(effort)) state.effort = effort;
}

function applyClaudeRow(state, row, sessionId) {
  observeClaudeUsage(state, row, sessionId);
  if (row.sessionId !== sessionId || row.isSidechain || row.isMeta || row.isCompactSummary === true) return;
  if (row.type === 'assistant') observeRunSettings(state, row.message?.model, row.effort);
  // Anything the AI itself did in this conversation: a call to the model or a reply.
  if (row.type === 'api-request' || row.type === 'assistant') state.engaged = true;
  if (row.type === 'system' || row.type === 'api-request') observeNotice(state, row);
  const at = Date.parse(row.timestamp);
  // Claude gave up on the turn and wrote its own error as the reply (a refused
  // login, a request it could not send): the turn is over, not still working.
  // A new model call (a retry) or a new request starts work again.
  if (row.type === 'assistant' && row.isApiErrorMessage === true && state.requestId && !(at < state.requestAt)) {
    Object.assign(state, { aborted: true, failed: true, complete: false, apiError: String(row.apiError || row.error || 'api_error').slice(0, 80) });
    return;
  }
  if (row.type === 'user' && row.message?.role === 'user') {
    const results = Array.isArray(row.message.content) ? row.message.content.filter(item => item?.type === 'tool_result') : [];
    if (results.length) {
      if (at >= state.requestAt) for (const item of results) addResult(state, item.tool_use_id, item.content, item.is_error);
      return;
    }
    const request = readableRequest(textContent(row.message.content));
    if (isNonTaskRequest(request)) return;
    if (/^\[Request interrupted by user(?: for tool use)?\]/u.test(request)) { state.aborted = true; state.complete = false; return; }
    // Claude writes background-agent notifications as user rows, sometimes
    // without isMeta. They must not replace the human request or erase an
    // already completed answer (notifications can arrive after turn_duration).
    if (row.sourceToolUseID || /^\s*<(?:task-notification|task_notification|subagent_notification|agent_notification|collaboration_notification)(?:\s|>)/iu.test(request)) return;
    if (request && row.uuid && Number.isFinite(at) && row.uuid !== state.requestId) {
      const continuationOf = state.awaitingResponse && acknowledgement(request) ? state.rootRequestId || state.requestId : '';
      archiveRequest(state);
      Object.assign(state, { rootRequestId: continuationOf || row.uuid, continuationOf, aborted: false, failed: false, apiError: '', awaitingResponse: false, request, requestId: row.uuid, requestAt: at, answer: '', complete: false, completedTail: '', turnFinishedAt: null, pendingBackgroundAgents: 0, tools: [], toolsOmitted: 0, updates: [], updatesOmitted: 0, absorbed: [] });
    }
  } else if (row.type === 'attachment' && row.attachment?.type === 'queued_command' && state.requestId) {
    // A message typed while Claude works joins the running turn. Claude logs it
    // here, not as a new user row, so that turn's end is also its reply.
    const item = row.attachment;
    const text = typeof item.prompt === 'string' ? item.prompt : '';
    if (text && Number.isFinite(at) && at >= state.requestAt && (!item.origin?.kind || item.origin.kind === 'human')) {
      state.absorbed = [...(state.absorbed || []), { text: detachedPrefix(text, 8000), at }].slice(-8);
    }
  } else if (row.type === 'api-request') {
    state.aborted = false;
    state.failed = false;
    state.apiError = '';
    state.complete = false;
    state.completedTail = '';
    state.turnFinishedAt = null;
    state.pendingBackgroundAgents = 0;
  } else if (row.type === 'assistant' && state.requestId && row.message?.role === 'assistant' && at >= state.requestAt) {
    if (Array.isArray(row.message.content)) for (const item of row.message.content) {
      if (item?.type === 'tool_use') addCall(state, item.id, item.name, item.input);
    }
    const answer = textContent(row.message.content);
    recordAnswer(state, answer);
    state.awaitingResponse = state.tools?.some(tool => /^(?:AskUserQuestion|request_user_input)$/u.test(tool.name) && tool.status === 'called') || /(?:승인|허용|진행|선택|어느|어떤).{0,80}[?？]\s*$/u.test(answer) || /(?:shall I|may I|which option).{0,80}\?\s*$/iu.test(answer);
    state.complete = row.message.stop_reason === 'end_turn' && Boolean(state.answer);
    state.turnFinishedAt = null;
    state.completedTail = state.complete ? row.uuid : '';
    if (state.complete) state.completedAt = at;
  } else if (row.type === 'system' && state.complete && state.completedTail
    && row.parentUuid === state.completedTail && row.uuid && at >= state.completedAt) {
    // Claude can finish a reply while a background server keeps metadata in
    // `shell`. Require its linked turn-end record, not just a quiet shell.
    if (row.subtype === 'stop_hook_summary') state.completedTail = row.uuid;
    else if (row.subtype === 'turn_duration') {
      state.turnFinishedAt = at;
      // Helper AIs it launched in the background still run: Claude's session
      // status stays "busy", but this turn is over.
      state.pendingBackgroundAgents = Number(row.pendingBackgroundAgentCount) || 0;
    }
  } else if (row.type === 'attachment' && /^hook_/u.test(row.attachment?.type || '') && state.complete && state.completedTail
    && row.parentUuid === state.completedTail && row.uuid && at >= state.completedAt) {
    // A Stop hook's own record (hook_success) sits between the answer and
    // stop_hook_summary; the linked turn end runs through it.
    state.completedTail = row.uuid;
  }
}

function applyCodexRow(state, row) {
  observeCodexUsage(state, row);
  const event = row.payload || {};
  if (row.type === 'turn_context') observeRunSettings(state, event.model, event.effort || event.collaboration_mode?.settings?.reasoning_effort);
  const at = Date.parse(row.timestamp);
  if (row.type === 'event_msg' && event.type === 'task_started') {
    const continuationParent = state.awaitingResponse ? state.rootRequestId || state.requestId : '';
    archiveRequest(state);
    Object.assign(state, { continuationParent, aborted: false, failed: false, awaitingResponse: false, turnId: event.turn_id, request: '', requestId: '', requestAt: at, answer: '', plan: '', complete: false, tools: [], toolsOmitted: 0, updates: [], updatesOmitted: 0 });
  } else if (row.type === 'response_item' && event.type === 'message' && event.role === 'user' && state.turnId) {
    const request = textContent(event.content);
    if (request && !isNonTaskRequest(request)) Object.assign(state, { request, requestId: state.turnId, rootRequestId: state.continuationParent && acknowledgement(request) ? state.continuationParent : state.turnId, requestAt: at, answer: '', complete: false });
  } else if (row.type === 'event_msg' && event.type === 'user_message' && state.turnId) {
    if (event.message && !isNonTaskRequest(event.message)) Object.assign(state, { request: String(event.message), requestId: state.turnId, rootRequestId: state.continuationParent && acknowledgement(event.message) ? state.continuationParent : state.turnId, requestAt: at, complete: false });
  } else if (row.type === 'event_msg' && event.type === 'task_complete' && event.turn_id === state.turnId && state.requestId) {
    // The turn's end does not name a plan (src/codexPlan.js).
    const last = state.plan || event.last_agent_message;
    recordAnswer(state, String(last || ''));
    state.awaitingResponse = state.tools?.some(tool => /^(?:AskUserQuestion|request_user_input)$/u.test(tool.name) && tool.status === 'called') || /(?:승인|허용|진행|선택|어느|어떤).{0,80}[?？]\s*$/u.test(state.answer) || /(?:shall I|may I|which option).{0,80}\?\s*$/iu.test(state.answer);
    state.completedAt = at;
    state.complete = Boolean(last && state.answer && at >= state.requestAt);
    // A turn that ended on an error (usage limit, stream failure) is logged as
    // complete with no final message. It is over: without this the terminal
    // stayed "working" until the next request.
    if (!last) Object.assign(state, { aborted: true, failed: true });
  } else if (row.type === 'event_msg' && ['turn_aborted', 'task_aborted'].includes(event.type)) {
    if (event.turn_id && event.turn_id !== state.turnId) return;
    state.complete = false;
    state.aborted = true;
  } else if (row.type === 'response_item' && state.requestId && at >= state.requestAt && (!event.turn_id || event.turn_id === state.turnId)) {
    // Older Codex labels a visible reply by `channel`; current Codex by
    // `phase` (commentary, final_answer). Hidden reasoning has neither.
    const said = event.type === 'message' && event.role === 'assistant' ? textContent(event.content) : '';
    if (said) state.plan = hasPlan(said) ? withoutPlanTags(said) : '';
    if (said && (['commentary', 'final'].includes(event.channel)
      || !event.channel && ['commentary', 'final_answer'].includes(event.phase))) recordAnswer(state, withoutPlanTags(said));
    else if (['function_call', 'custom_tool_call'].includes(event.type)) addCall(state, event.call_id, event.name, event.arguments || event.input);
    else if (['function_call_output', 'custom_tool_call_output'].includes(event.type)) addResult(state, event.call_id, event.output, undefined);
    else if (event.type === 'web_search_call') {
      addCall(state, event.id, 'web_search', event);
      if (event.status === 'completed') addResult(state, event.id, 'Provider reports web search completed; fetched body not included.', false);
    }
  }
}

function project(state, idle = true) {
  const completed = state.complete && idle;
  const request = detachedPrefix(state.request || '', 8000);
  const evidence = state.requestId && state.answer ? `USER:\n${request}\n\nASSISTANT (${completed ? 'completed answer' : 'current report'}):\n${bounded(state.answer, 16000)}` : '';
  return { available: true, inputWaiting: idle, state: state.aborted ? 'interrupted' : completed ? 'completed' : idle ? 'unconfirmed' : 'working',
    request, requestId: state.requestId, rootRequestId: state.rootRequestId || state.requestId,
    requestAt: state.requestAt, completedAt: state.completedAt, awaitingResponse: Boolean(state.awaitingResponse), failed: Boolean(state.failed), apiError: state.apiError || '',
    absorbed: (state.absorbed || []).map(item => ({ text: item.text, at: item.at })),
    model: state.model || '', effort: state.effort || '',
    tools: toolEvidence(state), context: reviewContext(state), updates: assistantUpdates(state),
    usage: tokenUsage(state), context: contextUsage(state), limits: limitUsage(state), partialEvidence: evidence, evidence: completed ? evidence : '',
    progress: idle ? null : currentProgress(state), turn: idle ? null : turnStats(state) };
}

// Read only logs explicitly owned by the already matched child process. Never
// pick the newest conversation, infer ownership from cwd, or inspect key files.
class TerminalReviewCompletion {
  constructor({ claudeHome = '', claudeHomes = null, codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), platform = process.platform, execute = runFile } = {}) {
    // Each Claude process writes sessions/<pid>.json under its own config
    // folder (claude-ubion uses ~/.claude-ubion), so search all of them.
    this.claudeHomes = claudeHomes || (claudeHome ? () => [claudeHome] : cachedClaudeHomes());
    this.codexHome = codexHome; this.platform = platform; this.execute = execute;
    this.logs = new Map(); this.paths = new Map(); this.profiles = new Map(); this.evidence = new ReviewEvidenceIndex();
  }

  async logState(file, provider, sessionId = '') {
    const stat = await fs.stat(file);
    let record = this.logs.get(file);
    if (record && record.size === stat.size && record.mtime === stat.mtimeMs) return record.state;
    const continuation = record && record.ino === stat.ino && stat.size > record.size && stat.size - record.size <= MAX_READ && record.sessionId === sessionId;
    const start = continuation ? Math.max(record.size, stat.size - MAX_READ) : Math.max(0, stat.size - FIRST_READ);
    if (!continuation) this.evidence.reset(file);
    const state = continuation ? { ...record.state } : {};
    if (!continuation) state.tokenHistoryPartial = start > 0;
    // Read in slices and parse line by line. A first read covers up to 32 MB;
    // turning it into one string (and an array of lines) cost ~100 MB per log
    // at once, for every AI terminal in the same sync, and the process kept
    // that memory afterwards.
    let pending = continuation ? record.carry : Buffer.alloc(0);
    let offset = continuation ? record.size - record.carry.length : start;
    let skipFirst = start > 0 && !continuation;
    const consume = data => {
      let at = 0;
      if (skipFirst) {
        const newline = data.indexOf(10);
        if (newline < 0) { offset += data.length; return Buffer.alloc(0); }
        at = newline + 1; offset += at; skipFirst = false;
      }
      for (let newline = data.indexOf(10, at); newline >= 0; at = newline + 1, newline = data.indexOf(10, at)) {
        const bytes = data.subarray(at, newline), rowOffset = offset; offset += bytes.length + 1;
        let row; try { row = JSON.parse(bytes.toString('utf8')); } catch { continue; }
        if (provider === 'claude') applyClaudeRow(state, row, sessionId); else applyCodexRow(state, row);
        this.evidence.add(file, stat, provider, sessionId, state.requestId, row, rowOffset, bytes);
      }
      return data.subarray(at);
    };
    const handle = await fs.open(file, 'r');
    try {
      for (let position = start; position < stat.size;) {
        const chunk = Buffer.alloc(Math.min(READ_SLICE, stat.size - position));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
        if (bytesRead !== chunk.length) throw new Error('Conversation changed while reading');
        position += bytesRead;
        pending = consume(pending.length ? Buffer.concat([pending, chunk]) : chunk);
      }
      const after = await handle.stat();
      if (after.ino !== stat.ino || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error('Conversation changed while reading');
    }
    finally { await handle.close(); }
    // The unfinished last line waits for the next read; copy it so the slice it
    // came from can be freed.
    const carry = Buffer.from(pending);
    state.source = { file, requestId: state.requestId, fingerprint: this.evidence.manifest(file, state.requestId).fingerprint, skippedBytes: continuation ? record?.state?.source?.skippedBytes || 0 : start };
    record = { size: stat.size, mtime: stat.mtimeMs, ino: stat.ino, carry, state, sessionId };
    this.logs.set(file, record);
    if (this.logs.size > 64) this.logs.delete(this.logs.keys().next().value);
    return state;
  }

  async prepareEvidence(source, context, query = {}) {
    if (!source) return null;
    let current;
    try {
      const records = await this.evidence.readScoped(source.file, source.requestId);
      // Bound main-process ranking work separately from the verified disk read.
      if (records.reduce((n, record) => n + record.text.length, 0) > 256000) {
        throw Object.assign(new Error('Evidence ranking limit'), { code: 'ranking-limit' });
      }
      const selected = selectRefined(records, bounded(query.request, 8000), { budget: 8000, searchContext: bounded(query.text, 12000) });
      if (selected.readChars > 24000) throw Object.assign(new Error('Protected evidence exceeds prompt limit'), { code: 'protected-prompt-limit' });
      const manifest = this.evidence.manifest(source.file, source.requestId);
      const ranked = [...manifest.records].sort((a, b) => Number(b.critical) - Number(a.critical));
      current = { ...manifest, ...selected,
        records: ranked.slice(0, 64).map(({ id, role, critical }) => ({ id, role, critical })),
        readCount: records.length, manifestOmitted: Math.max(0, manifest.records.length - 64),
        selection: { policy: 'protected-bm25-mmr', budget: selected.budget, protectedChars: selected.protectedChars,
          budgetOverflow: selected.budgetOverflow, partialDefinitions: selected.partialDefinitions,
          sourceRecords: records.length, selectedSpans: selected.recovered.length,
          omittedChars: records.filter(record => record.role === 'tool').reduce((n, record) => n + record.text.length, 0) - selected.readChars } };
    } catch (error) {
      // Changed/unavailable/oversized records cannot establish complete coverage.
      // Preserve bounded, independently verified recovery and expose the limit.
      current = await this.evidence.prepare(source.file, source.requestId);
      current.selection = { policy: 'bounded-fallback', incomplete: true,
        reason: ['unindexed', 'local-read-limit', 'ranking-limit', 'protected-prompt-limit'].includes(error.code) ? error.code : 'changed-or-unreadable' };
    }
    const prior = [];
    for (const item of (context?.items || []).slice(-6)) {
      if (!item.requestId || item.requestId === source.requestId) continue;
      const records = this.evidence.manifest(source.file, item.requestId).records.filter(record => record.critical && record.role !== 'user');
      if (records.length) prior.push(...await this.evidence.retrieve(source.file, item.requestId, records.sort((a, b) => Number(b.role === 'tool') - Number(a.role === 'tool')).slice(0, 1).map(record => record.id), 1200));
    }
    const allowed = new Set([...(context?.items || []), ...(context?.conditions || [])].map(item => item.requestId).filter(Boolean));
    const linkedRecords = [...allowed].flatMap(requestId => this.evidence.manifest(source.file, requestId).records)
      .filter(record => record.critical).slice(-64).map(({ id, requestId, role }) => ({ id, requestId, role }));
    return { ...current, prior, linkedRecords, skippedBytes: source.skippedBytes || 0 };
  }
  async retrieveEvidence(source, ids, context) {
    if (!source) return [];
    const allowed = new Set([source.requestId, ...[...(context?.items || []), ...(context?.conditions || [])].map(item => item.requestId)]);
    const indexed = this.evidence.sources.get(source.file)?.records || [];
    const results = [];
    for (const id of [...new Set(ids)].slice(0, 4)) {
      const record = indexed.find(item => item.id === id && allowed.has(item.requestId));
      results.push(...await this.evidence.retrieve(source.file, record?.requestId || source.requestId, [id], Math.max(0, 8000 - results.reduce((sum, item) => sum + (item.text?.length || 0), 0))));
    }
    return results;
  }

  // The sessions/<pid>.json this exact process wrote. Another folder can still
  // hold the file of an ended process that had the same pid.
  async claudeSession(child) {
    const start = Date.parse(child.startedAt);
    for (const claudeHome of this.claudeHomes()) {
      const file = path.join(claudeHome, 'sessions', `${child.pid}.json`);
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile() || stat.size > 65536) continue;
        const metadata = JSON.parse(await fs.readFile(file, 'utf8')), recorded = Number(metadata.startedAt);
        if (metadata.pid !== child.pid || metadata.kind !== 'interactive' || !uuid(metadata.sessionId)
          || !Number.isFinite(start) || !Number.isFinite(recorded) || recorded < start - 2000 || recorded > start + 30000
          || typeof metadata.cwd !== 'string' || !path.isAbsolute(metadata.cwd)) continue;
        return { claudeHome, file, metadata };
      } catch { /* Not this folder's process, or a file being written. */ }
    }
    return {};
  }

  // The profile an observed Claude process runs on; null when it is not known.
  claudeProfile(child) {
    return this.profiles.get(`${child.pid}:${child.startedAt}`) || null;
  }

  async observe(child) {
    try {
      if (child.provider === 'claude') {
        const { claudeHome, file, metadata } = await this.claudeSession(child);
        if (!file) return { available: false };
        // A process keeps its config folder for life, so one look that could
        // not read it does not make the terminal's profile unknown again.
        this.profiles.set(`${child.pid}:${child.startedAt}`, claudeProfileId(claudeHome));
        if (this.profiles.size > 64) this.profiles.delete(this.profiles.keys().next().value);
        const log = runningTranscript(claudeHome, metadata);
        const state = await this.logState(log, 'claude', metadata.sessionId);
        const current = JSON.parse(await fs.readFile(file, 'utf8'));
        if (current.sessionId !== metadata.sessionId || current.startedAt !== metadata.startedAt || current.pid !== child.pid) return { available: false };
        const finishedWithBackgroundShell = current.status === 'shell'
          && Number.isFinite(state.turnFinishedAt) && state.turnFinishedAt >= state.completedAt
          && Number(current.statusUpdatedAt) >= state.turnFinishedAt;
        // Claude stays "busy" while helper AIs it left running in the background
        // work; its own linked turn-end record says how many it left.
        const finishedWithBackgroundAgents = current.status === 'busy' && state.complete
          && Number.isFinite(state.turnFinishedAt) && state.turnFinishedAt >= state.completedAt && state.pendingBackgroundAgents > 0;
        // A menu open after the turn's end (/model, /effort) makes it "waiting";
        // that is no work either.
        const finishedWithMenu = current.status === 'waiting' && state.complete
          && Number.isFinite(state.turnFinishedAt) && state.turnFinishedAt >= state.completedAt;
        // A conversation with no request and no model call yet does no work of its
        // own. After /clear Claude starts one while the background shells and
        // helper AIs of the cleared one keep its status "shell" or "busy".
        const nothingAsked = !state.requestId && !state.engaged;
        return { ...project(state, current.status === 'idle' || finishedWithBackgroundShell || finishedWithBackgroundAgents || finishedWithMenu || nothingAsked), conversationId: metadata.sessionId, source: state.source };
      }
      if (child.provider === 'codex' && ['darwin', 'linux'].includes(this.platform)) {
        const key = `${child.pid}:${child.startedAt}`;
        let owned = this.paths.get(key);
        if (!owned || Date.now() - owned.checkedAt > 10000) {
          const { stdout } = await this.execute('lsof', ['-a', '-p', String(child.pid), '-Fn'], { timeout: 2000, maxBuffer: 512 * 1024 });
          const root = path.resolve(this.codexHome) + path.sep;
          const files = [...new Set(stdout.split('\n').filter(line => line.startsWith('n')).map(line => line.slice(1))
            .filter(file => file.startsWith(root) && /[\\/]sessions[\\/].*[\\/]rollout-.*\.jsonl$/u.test(file)))];
          // Codex closes its rollout between writes, so an idle process often
          // holds none open. A log this exact process (pid + start time) was
          // seen owning stays its log until it is seen holding a different one.
          if (files.length === 0 && owned) owned.checkedAt = Date.now();
          // A Codex subagent keeps its own rollout open in the same process. The
          // log already seen as this process's own stays its log while it is
          // still among them; a first look at several is still ambiguous.
          else if (files.length > 1 && owned && files.includes(owned.file)) owned.checkedAt = Date.now();
          else if (files.length !== 1) return { available: false };
          else owned = { file: files[0], checkedAt: Date.now() };
          this.paths.set(key, owned);
          if (this.paths.size > 64) this.paths.delete(this.paths.keys().next().value);
        }
        const state = await this.logState(owned.file, 'codex');
        return { ...project(state, Boolean(state.complete)), conversationId: path.basename(owned.file), source: state.source };
      }
    } catch { /* Unknown versions, missing metadata and ambiguous identity fall back to screen signals. */ }
    return { available: false };
  }
}

module.exports = { TerminalReviewCompletion, applyClaudeRow, applyCodexRow };
