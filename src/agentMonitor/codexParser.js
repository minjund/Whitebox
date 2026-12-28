'use strict';

const path = require('path');
const { workspaceRootsFromEnvironment } = require('../attentionProject');
const { hasPlan, withoutPlanTags } = require('../codexPlan');
const { finalizedActivityState, observeActivity, activityAfterToolResult } = require('./activityState');
const { createCodexCollaboration } = require('./codexCollaboration');
const { createExecutionTracker, reconcileExecutionActivities } = require('./executionActivity');
const { codeModeCalls, clipToolText } = require('./codexCodeMode');
const { structuredInputRequest, structuredInputRequestText } = require('./responseIntent');
const {
  stageComprehensionCandidate,
  normalizedComprehensionContractPromptFingerprints,
  observeComprehensionContractPrompt,
  stripComprehensionContract,
} = require('../comprehensionPacket');

const COLLABORATION_TOOLS = new Set([
  'spawn_agent',
  'followup_task',
  'send_message',
  'interrupt_agent',
  'wait_agent',
  'list_agents',
]);

const OBSERVATION_CLOCK_SKEW_MS = 60_000;

function createCodexParser(dependencies) {
  const {
    thresholds: { ACTIVE_THRESHOLD_MS, STALE_TURN_THRESHOLD_MS },
    sessionOps: {
      addCodexMessage,
      addLifecycle,
      addMessage,
      baseSession,
      settleLifecycle,
      settleRunningLifecycle,
      trimSession,
    },
    textOps: {
      agentEnvelope,
      assistantResponseIntent,
      codexContentText,
      codexVisibleUserText,
      compactText,
      encryptedCollaborationText,
      isUserInputTool,
      jsonObject,
    },
    collaborationOps: {
      collaborationCapacity,
      collaborationTaskName,
      retainedAgentsFromValue,
      retainedAgentsFromWorldState,
    },
    usageOps: { codexUsage, contextInfo, modelContextWindow },
    storageOps: { readJsonLines },
    timeOps: { timestamp },
  } = dependencies;

  function rawContentText(value) {
    if (typeof value === 'string') return value;
    if (value == null) return '';
    if (Array.isArray(value)) return value.map(rawContentText).filter(Boolean).join('\n').trim();
    if (typeof value !== 'object') return String(value);
    for (const key of ['text', 'input_text', 'output_text', 'message']) {
      if (typeof value[key] === 'string') return value[key];
    }
    return '';
  }

  function visibleUserText(state, value) {
    const raw = rawContentText(value);
    observeComprehensionContractPrompt(state, raw);
    return codexVisibleUserText(stripComprehensionContract(raw));
  }

  function replaceFinalAssistantMessage(session, messageBody) {
    const text = compactText(messageBody, session.fullHistory ? Number.MAX_SAFE_INTEGER : 6000);
    for (let index = session.messages.length - 1; index >= 0; index -= 1) {
      if (session.messages[index]?.role !== 'assistant') continue;
      if (text) session.messages[index].text = text;
      else session.messages.splice(index, 1);
      return;
    }
  }

  function initializeSession(fileInfo, parsed, options = {}) {
    const metaRow = parsed.rows.find(row => row.type === 'session_meta');
    const meta = (metaRow && metaRow.payload) || {};
    const externalId = meta.id
      || meta.session_id
      || path.basename(fileInfo.file, '.jsonl').split('-').slice(-5).join('-');
    const session = baseSession('codex', externalId, fileInfo.file, fileInfo);
    session.fullHistory = Boolean(options.fullHistory);
    session.truncated = parsed.truncated;
    session.cwd = meta.cwd || '';
    session.originCwd = meta.cwd || '';
    session.model = meta.model || '';
    session.branch = meta.git && meta.git.branch || '';
    session.startedAt = timestamp(meta.timestamp || (metaRow && metaRow.timestamp), session.updatedAt);

    const forkedFromExternalId = String(meta.forked_from_id || '').trim();
    const validForkSource = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,193}$/u.test(forkedFromExternalId)
      && !/^(?:terminal|bridge):/iu.test(forkedFromExternalId)
      && !/^process-\d+$/iu.test(forkedFromExternalId);
    session.forkSourceSessionId = validForkSource ? `codex:${forkedFromExternalId}` : '';
    const historyBase = meta.history_base || {};
    const historyBaseExternalId = String(historyBase.thread_id || '').trim();
    const validHistoryBase = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,193}$/u.test(historyBaseExternalId)
      && !/^(?:terminal|bridge):/iu.test(historyBaseExternalId)
      && !/^process-\d+$/iu.test(historyBaseExternalId);
    session.forkHistoryBaseSessionId = validHistoryBase ? `codex:${historyBaseExternalId}` : '';
    const historyEndOrdinalExclusive = Number(historyBase.end_ordinal_exclusive);
    const historyEndByteOffset = Number(historyBase.end_byte_offset);
    session.forkHistoryEndOrdinalExclusive = Number.isSafeInteger(historyEndOrdinalExclusive)
      && historyEndOrdinalExclusive >= 0 ? historyEndOrdinalExclusive : null;
    session.forkHistoryEndByteOffset = Number.isSafeInteger(historyEndByteOffset)
      && historyEndByteOffset >= 0 ? historyEndByteOffset : null;
    const isCliFork = Boolean(session.forkSourceSessionId)
      && /^cli$/i.test(String(meta.source || '').trim());
    // The TUI can inherit source=vscode when launched from a desktop-hosted
    // shell. Its explicit originator still identifies a terminal conversation.
    const isTui = typeof meta.source === 'string' && /^codex-tui$/i.test(String(meta.originator || '').trim());
    if (isCliFork || isTui) {
      session.clientKind = 'codex-cli';
    } else if (/codex desktop/i.test(String(meta.originator || ''))) {
      session.clientKind = 'codex-desktop';
      session.sourceLabel = 'Codex 데스크톱 앱';
    } else if (/vscode|ide/i.test(String(meta.source || ''))) {
      session.clientKind = 'codex-ide';
      session.sourceLabel = 'Codex 앱';
    } else {
      session.clientKind = 'codex-cli';
    }

    const spawn = meta.source && meta.source.subagent && meta.source.subagent.thread_spawn;
    if (spawn && spawn.parent_thread_id) {
      session.parentId = `codex:${spawn.parent_thread_id}`;
      session.depth = Number(spawn.depth || 1);
      session.agentName = spawn.agent_nickname || spawn.agent_role || 'subagent';
      session.agentRole = spawn.agent_role || '';
      session.agentPath = spawn.agent_path || meta.agent_path || '';
      session.taskName = collaborationTaskName(session.agentPath);
    }
    return { session, meta };
  }

  function createParseState(session, meta) {
    return {
      latestUser: '',
      latestInternalGoal: '',
      goalContexts: new Set(),
      latestDelegationNarration: '',
      activeTurn: false,
      activeTurnId: '',
      lastTurnCompleted: false,
      turnHadMeaningfulOutput: false,
      lastFinalAnswer: '',
      lastFinalAnswerRaw: '',
      lastAssistantText: '',
      lastAssistantRaw: '',
      planReply: '',
      lastConversationRole: '',
      comprehensionContractObserved: false,
      comprehensionContractPromptFingerprints: [],
      pendingUserInputCalls: new Set(),
      pendingUserInputAt: new Map(),
      pendingUserInputText: new Map(),
      pendingUserInputRequests: new Map(),
      latestTs: session.updatedAt,
      observedWindow: Number(meta.context_window || 0),
      messageObservations: new Map(),
      collaboration: createCodexCollaboration(session, { compactText, timestamp }),
      executionTracker: createExecutionTracker({ compactText, timestamp }),
      sessionStartedMs: Date.parse(session.startedAt || '') || 0,
      activityState: 'idle',
      activityAt: 0,
    };
  }

  function observationAgeMs(state, fileInfo, now = Date.now()) {
    const latestRowAt = Date.parse(state.latestTs || '');
    const validObservation = value => Number.isFinite(value)
      && value > 0
      && value <= now + OBSERVATION_CLOCK_SKEW_MS;
    const observationCandidates = [
      Number(fileInfo && fileInfo.mtimeMs),
      Number(state.activityAt),
      latestRowAt,
    ].filter(validObservation);
    const observedAt = observationCandidates.length
      ? Math.max(...observationCandidates)
      : 0;
    return observedAt ? Math.max(0, now - observedAt) : Number.POSITIVE_INFINITY;
  }

  function beginObservedTurn(session, state, turnId = '') {
    const observedTurnId = compactText(turnId, 180);
    const switchingTurns = Boolean(observedTurnId && state.activeTurnId && observedTurnId !== state.activeTurnId);
    const startingNewTurn = !state.activeTurn || state.lastTurnCompleted || switchingTurns;
    state.activeTurn = true;
    state.lastTurnCompleted = false;
    if (startingNewTurn) {
      state.turnHadMeaningfulOutput = false;
      state.lastFinalAnswer = '';
      state.lastFinalAnswerRaw = '';
      state.lastAssistantText = '';
      state.lastAssistantRaw = '';
      state.planReply = '';
      state.lastConversationRole = '';
      if (!observedTurnId) state.activeTurnId = '';
    }
    if (observedTurnId) state.activeTurnId = observedTurnId;
    session.completedAt = null;
    session.completionObserved = false;
  }

  function resumeAfterObservedCompletion(session, state, observedAt) {
    if (!state.lastTurnCompleted && !session.completionObserved && !session.completedAt) return false;
    const completedAt = Date.parse(session.completedAt || '');
    const activityAt = Date.parse(timestamp(observedAt, null) || '');
    if (Number.isFinite(completedAt) && Number.isFinite(activityAt) && activityAt < completedAt) return false;
    beginObservedTurn(session, state);
    return true;
  }

  function turnEventTimestamp(value, row) {
    const normalized = timestamp(value || row.timestamp, row.timestamp);
    // CLI turn boundaries use Unix seconds; row timestamps retain milliseconds.
    // Recover that precision only within the same second, preserving stale guards.
    if (Number.isInteger(value) && value > 0 && value <= 10_000_000_000
      && Math.floor(Date.parse(row.timestamp) / 1000) === value) {
      return timestamp(row.timestamp, normalized);
    }
    return normalized;
  }

  function staleTaskCompletion(state, payload, row) {
    const completionTurnId = compactText(payload.turn_id, 180);
    if (state.activeTurn && state.activeTurnId && completionTurnId
      && completionTurnId !== state.activeTurnId) return true;
    const completedAt = Date.parse(turnEventTimestamp(payload.completed_at, row) || '');
    return Boolean(state.activeTurn && state.activityAt && Number.isFinite(completedAt)
      && completedAt < state.activityAt);
  }

  function recordSubagentActivity(session, state, payload, row, timing) {
    const activityMs = Date.parse(timestamp(payload.occurred_at_ms || row.timestamp, session.startedAt)) || timing.rowMs;
    if (!timing.ownCollaborationRow || (session.depth && state.sessionStartedMs && activityMs < state.sessionStartedMs)) return;
    if (session.depth && session.agentPath) {
      const activityPath = String(payload.agent_path || '').replace(/\/$/, '');
      const nestedPrefix = `${String(session.agentPath).replace(/\/$/, '')}/`;
      if (!activityPath.startsWith(nestedPrefix)) return;
    }
    if (payload.kind === 'started') {
      resumeAfterObservedCompletion(session, state, payload.occurred_at_ms || row.timestamp);
    }

    const childId = payload.agent_thread_id ? `codex:${payload.agent_thread_id}` : '';
    const agentPath = payload.agent_path || '';
    let record = state.collaboration.findSpawn({ childId, agentPath });
    if (!record) {
      const fallbackId = `activity:${payload.agent_thread_id || payload.agent_path || payload.event_id}`;
      record = state.collaboration.ensureSpawn(payload.kind === 'started'
        ? (payload.event_id || payload.agent_thread_id)
        : fallbackId);
    }
    record.childId = childId || record.childId;
    record.agentPath = payload.agent_path || record.agentPath;
    record.taskName = record.taskName || collaborationTaskName(record.agentPath);
    record.status = payload.kind === 'started' ? 'running' : (payload.kind || record.status);
    if (payload.kind === 'started' || !record.startedAt) {
      record.startedAt = timestamp(payload.occurred_at_ms || row.timestamp, record.startedAt || session.updatedAt);
    }
    if (payload.kind === 'completed' || payload.kind === 'interrupted') {
      record.completedAt = timestamp(payload.occurred_at_ms || row.timestamp, record.completedAt || session.updatedAt);
    }
    observeActivity(state, payload.kind === 'started' ? 'juggling' : 'working', payload.occurred_at_ms || row.timestamp);
    state.collaboration.addCommunication({
      id: `activity:${payload.event_id || payload.agent_thread_id}:${payload.kind}`,
      kind: payload.kind === 'started' ? 'started' : 'status',
      label: payload.kind === 'started' ? '도움 AI 작업 시작' : '도움 AI 상태 변경',
      from: 'Codex AI',
      to: record.agentPath,
      taskName: record.taskName,
      childId: record.childId,
      text: payload.kind || '',
      timestamp: payload.occurred_at_ms || row.timestamp,
    });
  }

  function processEventMessage(session, state, row, payload, timing) {
    if (payload.type === 'task_started') {
      const startedAt = turnEventTimestamp(payload.started_at, row);
      beginObservedTurn(session, state, payload.turn_id);
      state.latestDelegationNarration = '';
      observeActivity(state, 'thinking', startedAt);
      addLifecycle(session, {
        id: payload.turn_id,
        type: 'turn-start',
        label: '턴 시작',
        status: 'running',
        timestamp: startedAt,
      });
    } else if (payload.type === 'task_complete') {
      if (staleTaskCompletion(state, payload, row)) return;
      const completedAt = turnEventTimestamp(payload.completed_at, row);
      state.activeTurn = false;
      state.lastTurnCompleted = true;
      settleRunningLifecycle(session, completedAt);
      session.completedAt = timestamp(completedAt, session.updatedAt);
      state.turnHadMeaningfulOutput = state.turnHadMeaningfulOutput || Boolean(compactText(payload.last_agent_message));
      session.completionObserved = state.turnHadMeaningfulOutput;
      state.pendingUserInputCalls.clear();
      state.pendingUserInputAt.clear();
      state.pendingUserInputText.clear();
      state.pendingUserInputRequests.clear();
      observeActivity(state, session.completionObserved ? 'attention' : 'idle', completedAt);
      if (state.planReply || payload.last_agent_message) {
        state.lastFinalAnswerRaw = state.planReply || rawContentText(payload.last_agent_message);
        state.lastFinalAnswer = compactText(state.lastFinalAnswerRaw, 6000);
        state.lastAssistantText = state.lastFinalAnswer;
        state.lastAssistantRaw = state.lastFinalAnswerRaw;
        state.lastConversationRole = 'assistant';
      }
      addLifecycle(session, {
        id: payload.turn_id,
        type: 'turn-complete',
        label: 'AI 답변 완료',
        detail: payload.duration_ms ? `${payload.duration_ms}밀리초` : '',
        status: 'done',
        timestamp: completedAt,
      });
    } else if (payload.type === 'sub_agent_activity') {
      recordSubagentActivity(session, state, payload, row, timing);
    } else if (payload.type === 'user_message') {
      const rawUser = rawContentText(payload.message || payload.text_elements);
      const workspaceRoots = workspaceRootsFromEnvironment(rawUser);
      if (workspaceRoots) session.workspaceRoots = workspaceRoots;
      const text = visibleUserText(state, rawUser);
      if (!text) return;
      if (/<codex_internal_context(?:\s|>)/i.test(rawUser)) {
        state.latestInternalGoal = text;
        if (/<codex_internal_context[^>]*\bsource=["']goal["']/i.test(rawUser)) state.goalContexts.add(`${row.timestamp || ''}:${text}`);
        return;
      }
      beginObservedTurn(session, state);
      state.latestUser = text;
      state.lastConversationRole = 'user';
      state.pendingUserInputCalls.clear();
      state.pendingUserInputAt.clear();
      state.pendingUserInputText.clear();
      state.pendingUserInputRequests.clear();
      observeActivity(state, 'thinking', row.timestamp);
      const key = `u:${payload.client_id || row.timestamp}:${text}`;
      addCodexMessage(session, state.messageObservations, { id: key, role: 'user', text, timestamp: row.timestamp }, 'event');
    } else if (payload.type === 'agent_message') {
      const rawText = rawContentText(payload.message);
      const text = compactText(rawText);
      if (text) resumeAfterObservedCompletion(session, state, row.timestamp);
      if (text) observeActivity(state, 'working', row.timestamp);
      if (text) state.latestDelegationNarration = text;
      if (payload.phase === 'final_answer') {
        state.lastFinalAnswer = text;
        state.lastFinalAnswerRaw = rawText;
      }
      if (text) {
        state.lastAssistantText = text;
        state.lastAssistantRaw = rawText;
        state.lastConversationRole = 'assistant';
        state.turnHadMeaningfulOutput = true;
      }
      const key = `a:${row.timestamp}:${text}`;
      addCodexMessage(session, state.messageObservations, { id: key, role: 'assistant', text, timestamp: row.timestamp }, 'event');
    } else if (payload.type === 'agent_reasoning') {
      resumeAfterObservedCompletion(session, state, row.timestamp);
      observeActivity(state, 'thinking', row.timestamp);
      addLifecycle(session, {
        id: `r:${row.timestamp}`,
        type: 'reasoning',
        label: '다음 작업 확인 중',
        detail: '다음에 할 일을 확인하고 결과를 정리하는 중',
        status: 'running',
        timestamp: row.timestamp,
      });
    } else if (payload.type === 'turn_aborted') {
      state.activeTurn = false;
      state.activeTurnId = '';
      state.lastTurnCompleted = false;
      state.lastFinalAnswer = '';
      state.lastFinalAnswerRaw = '';
      state.lastAssistantText = '';
      state.lastAssistantRaw = '';
      state.planReply = '';
      state.lastConversationRole = '';
      state.pendingUserInputCalls.clear();
      state.pendingUserInputAt.clear();
      state.pendingUserInputText.clear();
      state.pendingUserInputRequests.clear();
      session.completedAt = null;
      session.completionObserved = false;
      settleRunningLifecycle(session, row.timestamp);
      observeActivity(state, 'idle', row.timestamp);
    } else if (payload.type === 'token_count' && payload.info) {
      session.usage = codexUsage(payload.info.total_token_usage);
      session.turnUsage = codexUsage(payload.info.last_token_usage);
      state.observedWindow = Number(payload.info.model_context_window || state.observedWindow);
    } else if (/failed|error/.test(String(payload.type || ''))) {
      session.status = 'failed';
      session.statusDetail = compactText(payload.message || payload.error || payload.type, 240);
      state.activeTurn = false;
      observeActivity(state, 'error', row.timestamp);
    }
  }

  function recordCollaborationToolCall(session, state, row, name, callId, args) {
    const rawMessage = compactText(args.message, 6000);
    const messageProtected = encryptedCollaborationText(rawMessage);
    if (name === 'spawn_agent') {
      const record = state.collaboration.ensureSpawn(callId);
      record.taskName = compactText(args.task_name, 180);
      record.agentPath = record.taskName
        ? `${session.agentPath || '/root'}/${record.taskName}`.replace(/\/+/g, '/')
        : record.agentPath;
      record.assignmentProtected = messageProtected;
      const directAssignment = rawMessage && !messageProtected ? rawMessage : '';
      record.assignment = directAssignment;
      record.assignmentObserved = Boolean(directAssignment);
      record.assignmentSource = directAssignment ? 'spawn-message' : (messageProtected ? 'protected' : 'unavailable');
      record.assignmentContext = messageProtected ? compactText(state.latestDelegationNarration, 6000) : '';
      record.sharedGoal = compactText(state.latestUser, 6000);
      record.startedAt = timestamp(row.timestamp, record.startedAt || session.updatedAt);
      state.collaboration.addCommunication({
        id: `assign:${callId}`,
        kind: 'assignment',
        label: '새 작업 배정',
        from: session.agentPath || '/root',
        to: record.agentPath,
        taskName: record.taskName,
        text: record.assignment,
        protected: record.assignmentProtected,
        assignmentSource: record.assignmentSource,
        timestamp: row.timestamp,
      });
    } else if (name === 'send_message' || name === 'followup_task') {
      const target = compactText(args.target, 180);
      if (name === 'followup_task') {
        const targetChildId = target
          ? (target.startsWith('codex:') ? target : `codex:${target}`)
          : '';
        const record = state.collaboration.findSpawn({
          childId: targetChildId,
          agentPath: target,
          taskName: collaborationTaskName(target),
        });
        if (record) {
          record.status = 'running';
          record.completedAt = null;
          record.lastSentAt = timestamp(row.timestamp, record.lastSentAt || record.startedAt || session.updatedAt);
        }
      }
      state.collaboration.addCommunication({
        id: `${name}:${callId}`,
        kind: name === 'followup_task' ? 'followup' : 'message',
        label: name === 'followup_task' ? '추가 작업 지시' : '메시지 전달',
        from: session.agentPath || '/root',
        to: target,
        taskName: collaborationTaskName(target),
        text: messageProtected ? '' : rawMessage,
        protected: messageProtected,
        timestamp: row.timestamp,
      });
    } else if (name === 'interrupt_agent') {
      const target = compactText(args.target, 180);
      state.collaboration.addCommunication({
        id: `interrupt:${callId}`,
        kind: 'interrupt',
        label: '작업 중단 요청',
        from: session.agentPath || '/root',
        to: target,
        taskName: collaborationTaskName(target),
        timestamp: row.timestamp,
      });
    }
    return messageProtected;
  }

  function processToolCall(session, state, row, payload, timing) {
    const name = payload.name || 'tool';
    const callId = payload.call_id || payload.id;
    const args = jsonObject(payload.arguments || payload.input);
    const collaborationTool = payload.namespace === 'collaboration' || COLLABORATION_TOOLS.has(name);
    if (collaborationTool && !timing.ownCollaborationRow) return;
    resumeAfterObservedCompletion(session, state, row.timestamp);
    state.collaboration.calls.set(String(callId || ''), { name, args, timestamp: row.timestamp });
    state.executionTracker.recordCall({
      name,
      callId,
      args,
      rawInput: payload.arguments || payload.input,
      at: row.timestamp,
    });
    state.turnHadMeaningfulOutput = true;
    observeActivity(state, isUserInputTool(name) ? 'notification' : 'working', row.timestamp);
    if (isUserInputTool(name)) {
      const requestId = String(callId || name);
      state.pendingUserInputCalls.add(requestId);
      if (!state.pendingUserInputAt.has(requestId)) state.pendingUserInputAt.set(requestId, timestamp(row.timestamp, state.latestTs));
      state.pendingUserInputText.set(requestId, structuredInputRequestText(args));
      state.pendingUserInputRequests.set(requestId, structuredInputRequest(args, requestId));
    }

    let collaborationMessageProtected = false;
    if (collaborationTool) {
      collaborationMessageProtected = recordCollaborationToolCall(session, state, row, name, callId, args);
    }
    const protectedToolText = name === 'followup_task' ? '보호된 추가 작업 지시' : '보호된 메시지 전달';
    const toolText = collaborationTool
      ? (name === 'spawn_agent'
        ? `담당 작업: ${args.task_name || '이름 정보 없음'}`
        : (collaborationMessageProtected
          ? protectedToolText
          : compactText(args.message || args.target || '', 1000)))
      : clipToolText(compactText(payload.arguments || payload.input, Number.MAX_SAFE_INTEGER), 1000, '…');
    // A code-mode cell is listed as the calls it makes (see codexCodeMode).
    const script = !collaborationTool && name === 'exec' && typeof payload.input === 'string' && !/^\s*\{/u.test(payload.input);
    const calls = script ? codeModeCalls(payload.input) : [];
    const rows = calls.length ? calls.map(call => ({ title: call.name, text: clipToolText(call.text, 1000, '…') })) : [{ title: name, text: toolText }];
    rows.forEach((item, index) => addMessage(session, {
      id: index ? `${callId}:${index}` : callId,
      role: 'tool',
      type: 'tool',
      title: item.title,
      text: item.text,
      status: payload.status || 'started',
      timestamp: row.timestamp,
    }));
    addLifecycle(session, {
      id: callId,
      type: collaborationTool ? 'collaboration' : 'tool',
      label: name,
      detail: toolText,
      status: payload.status === 'completed' ? 'done' : 'running',
      timestamp: row.timestamp,
    });
  }

  function processToolOutput(session, state, row, payload) {
    resumeAfterObservedCompletion(session, state, row.timestamp);
    settleLifecycle(session, payload.call_id, 'done', row.timestamp);
    const call = state.collaboration.calls.get(String(payload.call_id || ''));
    state.executionTracker.recordOutput({
      name: call && call.name,
      callId: payload.call_id,
      args: call && call.args || {},
      output: payload.output,
      at: row.timestamp,
      isError: payload.is_error === true || payload.status === 'failed',
    });
    state.turnHadMeaningfulOutput = true;
    observeActivity(state, activityAfterToolResult(session, state.executionTracker), row.timestamp);
    state.pendingUserInputCalls.delete(String(payload.call_id || ''));
    state.pendingUserInputAt.delete(String(payload.call_id || ''));
    state.pendingUserInputText.delete(String(payload.call_id || ''));
    state.pendingUserInputRequests.delete(String(payload.call_id || ''));
    const output = jsonObject(payload.output);
    if (call && call.name === 'spawn_agent') {
      const record = state.collaboration.ensureSpawn(payload.call_id);
      const childExternalId = compactText(output.agent_id || output.agentId, 180);
      if (childExternalId) {
        record.childId = childExternalId.startsWith('codex:') ? childExternalId : `codex:${childExternalId}`;
      }
      record.agentPath = compactText(output.task_name, 180) || record.agentPath;
      record.taskName = record.taskName || collaborationTaskName(record.agentPath);
    }
    if (call && call.name === 'list_agents') {
      session.collaboration.retainedAgents = retainedAgentsFromValue(payload.output)
        .map(agent => ({ ...agent, observedAt: timestamp(row.timestamp, session.updatedAt) }));
      session.collaboration.retainedObserved = true;
    }
    addLifecycle(session, { id: `out:${payload.call_id}`, type: 'tool-result', label: '도구 완료', status: 'done', timestamp: row.timestamp });
  }

  function processAgentMessage(session, state, row, payload, timing) {
    if (!timing.ownCollaborationRow) return;
    resumeAfterObservedCompletion(session, state, row.timestamp);
    const rawText = codexContentText(payload.content);
    const envelope = agentEnvelope(rawText);
    const from = compactText(payload.author || envelope.sender, 180);
    const to = compactText(payload.recipient || envelope.task, 180);
    const taskName = collaborationTaskName(from === (session.agentPath || '/root') ? to : from);
    const kind = envelope.type === 'FINAL_ANSWER' ? 'result' : (envelope.type === 'NEW_TASK' ? 'assignment' : 'message');
    const text = envelope.payload || (envelope.type ? '' : rawText);
    observeActivity(state, 'working', row.timestamp);
    const communication = state.collaboration.addCommunication({
      id: payload.id || `agent-message:${row.timestamp}:${from}:${to}`,
      kind,
      label: kind === 'result' ? '결과 보냄' : (kind === 'assignment' ? '작업 전달' : 'AI 메시지'),
      from,
      to,
      taskName,
      text,
      protected: !text && /encrypted_content/.test(JSON.stringify(payload.content || [])),
      timestamp: row.timestamp,
    });
    if (kind !== 'result') return;
    const record = [...state.collaboration.spawns.values()]
      .find(item => item.agentPath === from || item.taskName === taskName);
    if (!record) return;
    record.status = 'completed';
    record.completedAt = timestamp(row.timestamp, record.completedAt || session.updatedAt);
    record.result = text;
    communication.childId = record.childId;
  }

  function processConversationMessage(session, state, row, payload) {
    if (payload.role === 'developer') {
      const capacity = collaborationCapacity(codexContentText(payload.content));
      if (capacity) session.collaboration.capacity = capacity;
      return;
    }
    if (payload.role !== 'assistant' && payload.role !== 'user') return;
    const role = payload.role;
    const content = rawContentText(payload.content), rawText = role === 'assistant' ? withoutPlanTags(content) : content;
    // The turn's end does not name the plan (src/codexPlan.js).
    state.planReply = role === 'assistant' && hasPlan(content) ? rawText : '';
    if (role === 'user') {
      const workspaceRoots = workspaceRootsFromEnvironment(rawText);
      if (workspaceRoots) session.workspaceRoots = workspaceRoots;
    }
    const text = role === 'user' ? visibleUserText(state, rawText) : rawText;
    if (!text) return;
    if (role === 'user' && /<codex_internal_context(?:\s|>)/i.test(rawText)) {
      state.latestInternalGoal = text;
      if (/<codex_internal_context[^>]*\bsource=["']goal["']/i.test(rawText)) state.goalContexts.add(`${row.timestamp || ''}:${text}`);
      return;
    }
    if (role === 'user') {
      beginObservedTurn(session, state);
      state.latestUser = text;
      state.lastConversationRole = 'user';
      state.pendingUserInputCalls.clear();
      state.pendingUserInputAt.clear();
      state.pendingUserInputText.clear();
      state.pendingUserInputRequests.clear();
      observeActivity(state, 'thinking', row.timestamp);
    }
    if (role === 'assistant') {
      resumeAfterObservedCompletion(session, state, row.timestamp);
      observeActivity(state, 'working', row.timestamp);
      state.latestDelegationNarration = text;
      state.lastAssistantText = text;
      state.lastAssistantRaw = rawText;
      state.lastConversationRole = 'assistant';
      state.turnHadMeaningfulOutput = true;
    }
    const key = payload.id || `message:${role}:${row.timestamp}:${text.slice(0, 80)}`;
    addCodexMessage(session, state.messageObservations, { id: key, role, text, timestamp: row.timestamp }, 'response');
  }

  function processResponseItem(session, state, row, payload, timing) {
    if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
      processToolCall(session, state, row, payload, timing);
    } else if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
      processToolOutput(session, state, row, payload);
    } else if (payload.type === 'reasoning') {
      resumeAfterObservedCompletion(session, state, row.timestamp);
      observeActivity(state, 'thinking', row.timestamp);
      addLifecycle(session, {
        id: payload.id || `reasoning:${row.timestamp}`,
        type: 'reasoning',
        label: '다음 작업 확인 중',
        detail: '다음에 할 일을 확인하고 결과를 정리하는 중',
        status: 'running',
        timestamp: row.timestamp,
      });
    } else if (payload.type === 'agent_message') {
      processAgentMessage(session, state, row, payload, timing);
    } else if (payload.type === 'message') {
      processConversationMessage(session, state, row, payload);
    }
  }

  function processRow(session, state, row) {
    state.latestTs = timestamp(row.timestamp, state.latestTs);
    const payload = row.payload || {};
    const rowMs = Date.parse(timestamp(row.timestamp, session.startedAt)) || 0;
    const timing = {
      rowMs,
      ownCollaborationRow: !session.depth || !state.sessionStartedMs || !rowMs || rowMs >= state.sessionStartedMs,
    };
    if (row.type === 'turn_context') {
      session.model = payload.model || session.model;
      if (payload.cwd && !session.originCwd) session.originCwd = payload.cwd;
      session.cwd = payload.cwd || session.cwd;
    } else if (row.type === 'world_state') {
      const retainedText = payload.state && payload.state.environments && payload.state.environments.subagents;
      const retained = retainedAgentsFromWorldState(retainedText, row.timestamp);
      if (retainedText !== undefined) {
        session.collaboration.retainedAgents = retained;
        session.collaboration.retainedObserved = true;
      }
    } else if (row.type === 'event_msg') {
      processEventMessage(session, state, row, payload, timing);
    } else if (row.type === 'response_item') {
      processResponseItem(session, state, row, payload, timing);
    }
  }

  function finalizeSession(session, state, fileInfo) {
    session.updatedAt = state.latestTs;
    session.sharedGoal = session.depth ? compactText(state.latestUser, 6000) : '';
    session.title = session.depth
      ? (session.taskName || `${session.agentName} 도움 AI`)
      : (compactText(state.latestUser || state.latestInternalGoal, 180) || 'GPT 작업');
    session.result = state.lastFinalAnswer || (state.lastTurnCompleted ? state.lastAssistantText : '');
    if (!session.depth && state.goalContexts.size) session.loop = { kind: 'goal', iteration: state.goalContexts.size };
    const collaboration = state.collaboration.finalize(session.collaboration.retainedAgents);
    session.collaboration.spawns = collaboration.spawns;
    session.collaboration.communications = collaboration.communications;
    session.executions = reconcileExecutionActivities(state.executionTracker.finalize(), {
      staleAfterMs: STALE_TURN_THRESHOLD_MS,
      turnFinished: state.lastTurnCompleted,
      waitingForUser: session.status === 'waiting',
    });
    const windowInfo = modelContextWindow('codex', session.model, state.observedWindow);
    session.context = contextInfo(session.turnUsage.total || session.turnUsage.input, windowInfo);

    const observationAge = observationAgeMs(state, fileInfo);
    const recentTurnObservation = observationAge < STALE_TURN_THRESHOLD_MS;
    const recentActiveObservation = recentTurnObservation
      && ['thinking', 'working', 'juggling'].includes(state.activityState);

    if (session.status !== 'failed') {
      const pendingUserInput = state.pendingUserInputCalls.size > 0;
      const inputRequestId = [...state.pendingUserInputCalls].sort().join('|');
      const inputRequestedAt = inputRequestId
        ? inputRequestId.split('|').map(callId => state.pendingUserInputAt.get(callId)).filter(Boolean).sort().at(0) || null
        : null;
      const inputRequestText = structuredInputRequestText([...state.pendingUserInputCalls]
        .map(callId => state.pendingUserInputText.get(callId))
        .filter(Boolean));
      const inputRequests = [...state.pendingUserInputCalls]
        .sort()
        .flatMap(callId => state.pendingUserInputRequests.get(callId) || []);
      const responseIntent = assistantResponseIntent(state.lastAssistantText || state.lastFinalAnswer);
      session.responseIntent = pendingUserInput
        ? {
          category: 'required', required: true, optional: false,
          requestText: inputRequestText || responseIntent.requestText || '선택 또는 입력이 필요합니다.',
          requestId: inputRequestId, requestedAt: inputRequestedAt,
          requests: inputRequests,
          confidence: 'high', source: 'input-tool',
        }
        : { ...responseIntent, source: responseIntent.category === 'none' ? 'none' : 'assistant-message' };
      if (!session.depth && pendingUserInput) {
        session.status = 'waiting';
        session.statusDetail = '내 답변을 기다리는 중';
        session.statusObserved = true;
      } else if ((state.activeTurn || recentActiveObservation) && recentTurnObservation) {
        session.status = 'running';
        session.statusDetail = '턴 실행 중';
        session.statusObserved = true;
      } else if (state.lastTurnCompleted) {
        session.status = session.completionObserved ? 'completed' : 'idle';
        session.statusDetail = session.completionObserved ? '작업 완료' : '다음 요청 대기';
        session.statusObserved = false;
      } else {
        session.status = 'idle';
        session.statusDetail = state.activeTurn ? '마지막 요청 처리 기록이 종료됨' : '다음 요청 대기';
        session.statusObserved = observationAge < ACTIVE_THRESHOLD_MS;
      }
    }
    const rawFinalResponse = state.lastFinalAnswerRaw
      || (state.lastTurnCompleted ? state.lastAssistantRaw : '');
    session.comprehensionContractObserved = state.comprehensionContractObserved;
    session.comprehensionUserPromptFingerprints = normalizedComprehensionContractPromptFingerprints(state.comprehensionUserPromptFingerprints);
    session.comprehensionContractPromptFingerprints = normalizedComprehensionContractPromptFingerprints(
      state.comprehensionContractPromptFingerprints,
    );
    session.comprehensionContractInjected = false;
    const finalizedComprehension = stageComprehensionCandidate(session, rawFinalResponse, {
      stageCandidate: true,
    });
    session.questionnaireSource = session.completionObserved && session.status === 'completed'
      ? { prompt: state.latestUser, answer: finalizedComprehension.body } : null;
    if (finalizedComprehension.comprehension) {
      session.comprehension = finalizedComprehension.comprehension;
    }
    if (finalizedComprehension.candidate) {
      session.comprehensionCandidate = finalizedComprehension.candidate;
    }
    if (finalizedComprehension.candidateEligibility?.eligible) {
      const visibleFinalResponse = finalizedComprehension.body;
      session.result = compactText(visibleFinalResponse, 6000);
      state.lastFinalAnswer = session.result;
      state.lastAssistantText = session.result;
      replaceFinalAssistantMessage(session, visibleFinalResponse);
      const visibleIntent = assistantResponseIntent(visibleFinalResponse);
      session.responseIntent = {
        ...visibleIntent,
        source: visibleIntent.category === 'none' ? 'none' : 'assistant-message',
      };
    }
    session.activityState = finalizedActivityState({
      status: session.status,
      completionObserved: session.completionObserved,
      pendingInput: state.pendingUserInputCalls.size > 0,
      activeSubagents: session.collaboration.spawns.some(record => record.status === 'running'),
      recent: recentTurnObservation,
      observed: state.activityState,
    });
    trimSession(session);
    return session;
  }

  return function parseCodex(fileInfo, options = {}) {
    const parsed = readJsonLines(fileInfo.file, options.maxBytes, { fromStart: options.prefixOnly === true, range: options.range || null });
    if (!parsed.rows.length) return null;
    const { session, meta } = initializeSession(fileInfo, parsed, options);
    const state = createParseState(session, meta);
    for (const row of parsed.rows) processRow(session, state, row);
    return finalizeSession(session, state, fileInfo);
  };
}

module.exports = { createCodexParser };
