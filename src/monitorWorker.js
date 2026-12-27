'use strict';

const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { AgentMonitor, buildSummary } = require('./agentMonitor');
const { claudeHomes } = require('./claudeHomes');
const { TmuxMonitor, linkAgentSessions } = require('./tmuxMonitor');
const {
  ProcessMonitor,
  applyRuntimePresence,
  forkBridgeBindingGuardSessionIds,
  inferredBridgeBindings,
} = require('./processMonitor');
const { scanCodexAutomationHomes } = require('./automationMonitor');
const { reportRecoverableError } = require('./diagnostics');
const { enrichSession, enrichSessions } = require('./sessionIntelligence');
const { SourcePluginMonitorHost } = require('./sourcePlugins/monitorHost');
const { comprehensionState, validateComprehensionPacket } = require('./comprehensionPacket');
const { createSnapshotPublicationCoordinator } = require('./monitorPublicationCoordinator');
const { createMonitorScanScheduler } = require('./monitorScanScheduler');
const { detachedPrefix } = require('./detachedString');

const tmuxMonitor = new TmuxMonitor();
tmuxMonitor.scan();
const processMonitor = new ProcessMonitor();
const sourcePluginHost = new SourcePluginMonitorHost({
  home: workerData.home,
  platform: process.platform,
  settings: workerData.sourcePluginSettings || {},
});
sourcePluginHost.setRuntimeStatuses(workerData.sourcePluginStatuses || []);
for (const [pluginId, payload] of Object.entries(workerData.sourcePluginSnapshots || {})) {
  sourcePluginHost.setExternalSnapshot(pluginId, payload);
}

const monitor = new AgentMonitor({
  runsDir: workerData.runsDir,
  home: workerData.home,
  historyHomes: tmuxMonitor.historyHomes(),
  intervalMs: workerData.intervalMs || 1200,
  accountSwitches: workerData.accountSwitches,
});

monitor.setAvailability(workerData.availability || {});
let lastFingerprint = '';
let publishedSequence = 0;
let lastPublishedSessions = [];
let currentBridges = Array.isArray(workerData.bridges) ? workerData.bridges : [];
let currentCmuxSessions = Array.isArray(workerData.cmuxSessions) ? workerData.cmuxSessions : [];
const discoveryWatchers = [];
const scanScheduler = createMonitorScanScheduler(() => monitor.scanNow());
let stopping = false;

monitor.setBridgePresence(currentBridges);
monitor.setPinnedSessions([...currentBridges, ...currentCmuxSessions]);

function scheduleScan(delayMs = 80) {
  scanScheduler.request(delayMs);
}

// Live transcripts are written many times per second and every scan re-reads
// changed tails. File events coalesce to one scan at most every
// WATCH_SCAN_MIN_INTERVAL_MS after the previous scan ended (interval scans
// included); explicit refresh requests keep scheduleScan(0).
const WATCH_SCAN_MIN_INTERVAL_MS = 1_500;
function scheduleWatchScan() {
  const sinceLastScan = Date.now() - Number(monitor.lastScanEndedAt || 0);
  scheduleScan(Math.max(80, WATCH_SCAN_MIN_INTERVAL_MS - Math.max(0, sinceLastScan)));
}

const resolvedWatchPaths = new Map();

function resolveWatchPath(file) {
  let resolved = resolvedWatchPaths.get(file);
  if (!resolved) {
    if (resolvedWatchPaths.size > 4096) resolvedWatchPaths.clear();
    resolved = path.resolve(file);
    resolvedWatchPaths.set(file, resolved);
  }
  return resolved;
}

// A provider that has never run has no log folder yet; it is watched once it
// appears. Unwatched, a new conversation waited out the 60-second list cache
// (its background work, its chat state) until the app restarted.
const WATCH_RETRY_MS = 5_000;
const unwatchedRoots = new Set();
function watchRoot(root) {
  if (!fs.existsSync(root)) { unwatchedRoots.add(root); return false; }
  unwatchedRoots.delete(root);
  try {
    const watcher = fs.watch(root, { recursive: process.platform === 'win32' || process.platform === 'darwin' }, (eventType, filename) => {
      if (eventType === 'rename') {
        monitor.invalidateFiles(root);
        scheduleWatchScan();
        return;
      }
      const changed = filename ? path.resolve(root, String(filename)) : '';
      const known = changed && [...monitor.listCache.values()].some(entry => (entry.paths || []).some(file => resolveWatchPath(file) === changed));
      if (!known) monitor.invalidateFiles(root);
      scheduleWatchScan();
    });
    discoveryWatchers.push(watcher);
    return true;
  } catch (error) {
    reportRecoverableError(`session-watch:${root}`, error);
  }
  return false;
}
for (const root of [
  ...new Set([path.join(workerData.home, '.claude', 'projects'),
    // claude-ubion and similar wrappers write under ~/.claude-<name>.
    ...claudeHomes({ home: workerData.home }).map(dir => path.join(dir, 'projects'))]),
  path.join(workerData.home, '.codex', 'sessions'),
  path.join(workerData.home, '.gemini', 'tmp'),
  path.join(workerData.home, '.grok', 'sessions'),
  ...sourcePluginHost.watchRoots(),
]) watchRoot(root);
if (unwatchedRoots.size) {
  const retry = setInterval(() => {
    for (const root of [...unwatchedRoots]) if (watchRoot(root)) { monitor.invalidateFiles(root); scheduleWatchScan(); }
    if (!unwatchedRoots.size) clearInterval(retry);
  }, WATCH_RETRY_MS);
  if (typeof retry.unref === 'function') retry.unref();
}

function clip(value, limit) {
  const text = String(value == null ? '' : value).replace(/\u0000/g, '').trim();
  // Published cards are retained between scans; never pin the source text.
  return detachedPrefix(text, limit, '…');
}

/** Creates the compact renderer projection of a provider-neutral session message. */
function cardMessage(message) {
  return {
    id: message.id,
    role: message.role,
    type: message.type,
    title: clip(message.title, 80),
    text: clip(message.text, 420),
    status: message.status,
    timestamp: message.timestamp,
  };
}

function cardLifecycle(event) {
  return {
    id: event.id,
    type: event.type,
    label: clip(event.label, 100),
    detail: clip(event.detail, 180),
    status: event.status,
    timestamp: event.timestamp,
  };
}

function selectCardMessages(messages) {
  const list = messages || [];
  const selected = new Set();
  for (const role of ['user', 'assistant', 'tool']) {
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (list[index] && list[index].role === role) {
        selected.add(index);
        break;
      }
    }
  }
  return [...selected].sort((a, b) => a - b).map(index => cardMessage(list[index]));
}

function normalizedFingerprintText(value, limit) {
  return clip(value, limit).replace(/\s+/g, ' ');
}

function completionPresentationFingerprint(session) {
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  let latestAssistantText = '';
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== 'assistant') continue;
    latestAssistantText = message.text;
    break;
  }
  return [
    normalizedFingerprintText(session && session.result, 1200),
    normalizedFingerprintText(session && session.outcome && session.outcome.summary, 800),
    normalizedFingerprintText(latestAssistantText, 420),
  ];
}

function cardComprehension(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const status = String(value.status || '');
  if (status === 'ready') {
    const validation = validateComprehensionPacket(value.packet);
    if (!validation.ok) return comprehensionState('invalid');
    return comprehensionState('ready', JSON.parse(JSON.stringify(validation.packet)));
  }
  if (status === 'missing' || status === 'invalid' || status === 'unsupported') {
    return comprehensionState(status);
  }
  return null;
}

function cardSessionComprehension(session) {
  if (!session || session.parentId || Number(session.depth || 0) !== 0
    || String(session.status || '').toLowerCase() !== 'completed'
    || session.completionObserved !== true) return null;
  if (session.comprehensionContractInjected !== true) return comprehensionState('unsupported');
  const projected = cardComprehension(session.comprehension);
  if (projected) return projected;
  return comprehensionState(session.comprehensionContractInjected === true ? 'missing' : 'unsupported');
}

function comprehensionPresentationFingerprint(session) {
  const projected = cardSessionComprehension(session);
  if (!projected) return session && session.comprehensionContractInjected === true ? 'contract:1' : '';
  const serialized = JSON.stringify(projected);
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${session && session.comprehensionContractInjected === true ? 'contract:1' : 'contract:0'}:${projected.status}:${projected.schemaVersion}:${(hash >>> 0).toString(16)}`;
}

function cardCollaboration(value) {
  const collaboration = value || {};
  return {
    capacity: collaboration.capacity || { totalThreads: 0, subagents: 0, source: 'unknown' },
    retainedObserved: Boolean(collaboration.retainedObserved),
    retainedAgents: (collaboration.retainedAgents || []).slice(-30).map(agent => ({
      path: clip(agent.path, 180), taskName: clip(agent.taskName, 180), name: clip(agent.name, 120), status: agent.status, observedAt: agent.observedAt,
    })),
    metrics: collaboration.metrics || null,
    spawns: (collaboration.spawns || []).slice(-160).map(record => ({
      callId: record.callId,
      taskName: clip(record.taskName, 180),
      agentPath: clip(record.agentPath, 180),
      childId: record.childId,
      assignment: clip(record.assignment, 1200),
      assignmentObserved: Boolean(record.assignmentObserved),
      assignmentProtected: Boolean(record.assignmentProtected),
      assignmentSource: clip(record.assignmentSource, 80),
      assignmentContext: clip(record.assignmentContext, 1200),
      sharedGoal: clip(record.sharedGoal, 1200),
      status: record.status,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      result: clip(record.result, 1200),
      agentName: clip(record.agentName, 120),
      currentlyRetained: Boolean(record.currentlyRetained),
      inferred: Boolean(record.inferred),
    })),
    communications: (collaboration.communications || []).slice(-120).map(event => ({
      id: event.id,
      kind: event.kind,
      label: clip(event.label, 100),
      from: clip(event.from, 180),
      to: clip(event.to, 180),
      taskName: clip(event.taskName, 180),
      childId: event.childId,
      text: clip(event.text, 1200),
      protected: Boolean(event.protected),
      assignmentSource: clip(event.assignmentSource, 80),
      timestamp: event.timestamp,
    })),
  };
}

function cardExecutions(value) {
  const activities = Array.isArray(value) ? value : [];
  const tailStart = Math.max(0, activities.length - 120);
  const selected = new Set();
  for (let index = tailStart; index < activities.length; index += 1) selected.add(index);
  for (let index = 0; index < tailStart; index += 1) {
    if (activities[index] && activities[index].status === 'running') selected.add(index);
  }
  return [...selected].sort((a, b) => a - b).map(index => activities[index]).map(activity => ({
    id: activity.id,
    callId: activity.callId,
    kind: activity.kind,
    mode: activity.mode,
    tool: clip(activity.tool, 80),
    runtime: clip(activity.runtime, 80),
    label: clip(activity.label, 180),
    command: clip(activity.command, 1200),
    cwd: clip(activity.cwd, 360),
    status: activity.status,
    statusDetail: clip(activity.statusDetail, 180),
    output: clip(activity.output, 2400),
    backgroundId: clip(activity.backgroundId, 180),
    backgroundIdType: clip(activity.backgroundIdType, 40),
    exitCode: activity.exitCode == null ? null : Number(activity.exitCode),
    startedAt: activity.startedAt,
    updatedAt: activity.updatedAt,
    completedAt: activity.completedAt,
    source: activity.source,
  }));
}

function cardSession(session) {
  return {
    id: session.id,
    externalId: session.externalId,
    provider: session.provider,
    // Terminal background badges bind a card to the exact native log file
    // already proven to belong to a live AI process (src/terminalBackground.js).
    file: typeof session.file === 'string' ? session.file : '',
    parentId: session.parentId,
    depth: session.depth,
    agentName: session.agentName,
    agentRole: session.agentRole,
    agentPath: session.agentPath || '',
    taskName: session.taskName || '',
    sharedGoal: clip(session.sharedGoal, 1200),
    environment: session.environment,
    title: clip(session.title, 180),
    model: session.model,
    cwd: session.cwd,
    originCwd: session.originCwd || session.cwd,
    workspaceRoots: session.workspaceRoots || [],
    branch: session.branch,
    workspace: session.workspace,
    projectless: Boolean(session.projectless),
    source: session.source,
    sourceLabel: session.sourceLabel,
    clientKind: session.clientKind || '',
    forkSourceSessionId: session.forkSourceSessionId || '',
    forkHistoryBaseSessionId: session.forkHistoryBaseSessionId || '',
    forkHistoryEndOrdinalExclusive: session.forkHistoryEndOrdinalExclusive,
    forkHistoryEndByteOffset: session.forkHistoryEndByteOffset,
    sourcePluginId: session.sourcePluginId || '',
    sourcePlugin: session.sourcePlugin || null,
    readOnly: Boolean(session.readOnly),
    controlAuthority: session.controlAuthority || '',
    importMode: session.importMode || '',
    orchestrator: session.orchestrator || '',
    modelProvider: session.modelProvider || '',
    modelProviderLabel: session.modelProviderLabel || '',
    provenance: session.provenance || null,
    terminalBackend: session.terminalBackend || '',
    presentation: session.presentation || null,
    status: session.status,
    activityState: session.activityState || '',
    statusDetail: clip(session.statusDetail, 180),
    statusObserved: session.statusObserved,
    responseIntent: session.responseIntent,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    endedAt: session.endedAt,
    completedAt: session.completedAt,
    completionObserved: Boolean(session.completionObserved),
    comprehensionContractInjected: session.comprehensionContractInjected === true,
    comprehension: cardSessionComprehension(session),
    result: clip(session.result, 1200),
    delegation: session.delegation ? {
      taskName: clip(session.delegation.taskName, 180),
      assignment: clip(session.delegation.assignment, 1200),
      assignmentObserved: Boolean(session.delegation.assignmentObserved),
      assignmentProtected: Boolean(session.delegation.assignmentProtected),
      assignmentSource: clip(session.delegation.assignmentSource, 80),
      assignmentContext: clip(session.delegation.assignmentContext, 1200),
      sharedGoal: clip(session.delegation.sharedGoal, 1200),
      result: clip(session.delegation.result, 1200),
      startedAt: session.delegation.startedAt,
      completedAt: session.delegation.completedAt,
      currentlyRetained: Boolean(session.delegation.currentlyRetained),
    } : null,
    truncated: session.truncated,
    runId: session.runId,
    usage: session.usage,
    context: session.context,
    childIds: session.childIds,
    runtimePresence: session.runtimePresence || [],
    loop: session.loop && typeof session.loop === 'object' ? {
      kind: clip(session.loop.kind, 40),
      iteration: Math.max(0, Number(session.loop.iteration || 0)),
      phase: clip(session.loop.phase, 40),
    } : (session.loop === true ? true : null),
    collaboration: cardCollaboration(session.collaboration),
    executions: cardExecutions(session.executions),
    attention: session.attention,
    progress: session.progress,
    health: session.health,
    controlCapabilities: session.controlCapabilities,
    sourceControlCapabilities: session.sourceControlCapabilities || null,
    controlUnavailableReasons: session.controlUnavailableReasons || {},
    evidence: session.evidence,
    outcome: session.outcome,
    messages: selectCardMessages(session.messages),
    lifecycle: (session.lifecycle || []).slice(-2).map(cardLifecycle),
    resources: session.resources || { browserTabs: [] },
  };
}

function forkPublicationFingerprintState(forkBindingGuardSessionIds = [], bridges = []) {
  const guardedSessionIds = [...new Set((Array.isArray(forkBindingGuardSessionIds)
    ? forkBindingGuardSessionIds
    : [])
    .map(value => String(value || '').trim())
    .filter(Boolean))].sort();
  const provisionalForkBridges = (Array.isArray(bridges) ? bridges : [])
    .filter(bridge => bridge && (
      String(bridge.agentForkSourceSessionId || '').trim()
      || String(bridge.agentForkSourceSignature || '').trim()
      || String(bridge.forkProofAuthority || '').trim()
    ))
    .map(bridge => [
      String(bridge.id || '').trim(),
      String(bridge.bridgeId || '').trim(),
      String(bridge.linkedSessionId || '').trim(),
      String(bridge.terminalId || '').trim(),
      String(bridge.provider || '').trim().toLowerCase(),
      Number.isSafeInteger(Number(bridge.pid)) ? Number(bridge.pid) : 0,
      String(bridge.cwd || '').trim(),
      String(bridge.startedAt || '').trim(),
      String(bridge.environment || '').trim().toLowerCase(),
      String(bridge.distro || '').trim().toLowerCase(),
      String(bridge.agentForkSourceSessionId || '').trim(),
      String(bridge.agentForkSourceSignature || '').trim().toLowerCase(),
      String(bridge.creationId || '').trim(),
      String(bridge.forkProofAuthority || '').trim(),
    ])
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return [guardedSessionIds, provisionalForkBridges];
}

// What a published card shows of one session. A card whose row and source
// arrays are unchanged within the same minute is reused instead of rebuilt.
function sessionFingerprintRow(session) {
  return [
    session.id,
    session.updatedAt,
    session.status,
    session.activityState,
    completionPresentationFingerprint(session),
    comprehensionPresentationFingerprint(session),
    session.usage && session.usage.total,
    session.context && session.context.used,
    session.originCwd,
    JSON.stringify(session.workspaceRoots || []),
    session.workspace,
    Boolean(session.projectless),
    session.loop && `${session.loop.kind || ''}:${session.loop.iteration || 0}:${session.loop.phase || ''}`,
    session.childIds && session.childIds.length,
    session.collaboration && session.collaboration.metrics && Object.values(session.collaboration.metrics).join(':'),
    session.collaboration && session.collaboration.communications && session.collaboration.communications.length,
    session.collaboration && session.collaboration.communications && session.collaboration.communications.at(-1) && session.collaboration.communications.at(-1).id,
    (session.executions || []).map(activity => `${activity.id}:${activity.status}:${activity.mode}:${activity.backgroundId || ''}:${activity.updatedAt || ''}`).join(','),
    session.attention && `${session.attention.category}:${session.attention.kind}:${session.attention.required}:${session.attention.actionable}:${session.attention.source || ''}:${session.attention.requestId || ''}`,
    session.progress && `${session.progress.stage}:${session.progress.percent}:${session.progress.currentStep}`,
    session.health && `${session.health.level}:${session.health.signals.map(signal => signal.code).join(',')}`,
    session.outcome && `${session.outcome.status}:${session.outcome.artifacts.length}:${session.outcome.checks.length}`,
    session.sourcePlugin && `${session.sourcePlugin.id}:${session.sourcePlugin.revision}`,
    session.sourcePluginId && `${session.controlAuthority || ''}:${Boolean(session.readOnly)}:${JSON.stringify(session.sourceControlCapabilities || {})}`,
    session.forkSourceSessionId || '',
    session.forkHistoryBaseSessionId || '',
    session.forkHistoryEndOrdinalExclusive,
    session.forkHistoryEndByteOffset,
    session.provenance && `${session.provenance.source?.id || ''}:${session.provenance.provider?.id || ''}:${session.provenance.environment?.kind || ''}:${session.provenance.runtime?.kind || ''}`,
    (session.resources?.browserTabs || []).map(tab => `${tab.id || ''}:${tab.title || ''}:${tab.url || ''}:${tab.status || ''}`).join(','),
    (session.runtimePresence || []).map(item => `${item.id}:${item.pid}:${item.terminalId || ''}`).join(','),
  ];
}

function fingerprint(
  snapshot,
  tmux,
  automations,
  sourcePlugins = [],
  forkBindingGuardSessionIds = [],
  bridges = [],
  rows = null,
) {
  const sessions = rows || snapshot.sessions.map(sessionFingerprintRow);
  const tmuxState = (tmux.distros || []).flatMap(distro => (distro.sessions || []).flatMap(tmuxSession => (tmuxSession.windows || []).flatMap(window => (window.panes || []).map(pane => [
    distro.name,
    tmuxSession.id,
    window.id,
    pane.id,
    pane.pid,
    pane.command,
    pane.cwd,
    pane.active,
    pane.dead,
    pane.agent && pane.agent.provider,
    pane.agent && pane.agent.linkedSessionId,
    pane.agent && pane.agent.linkAuthority,
    pane.agent && pane.agent.updatedAt,
  ]))));
  const automationState = (automations || []).map(item => [
    item.id, item.name, item.status, item.rrule, item.nextRunAt, item.updatedAt, (item.cwds || []).join('|'),
  ]);
  const sourceState = sourcePlugins.map(item => [
    item.id,
    item.state,
    item.available,
    item.reason,
    item.sessionCount,
    JSON.stringify(item.capabilities || {}),
    JSON.stringify(item.managedSessionIds || []),
  ]);
  const forkPublicationState = forkPublicationFingerprintState(forkBindingGuardSessionIds, bridges);
  return JSON.stringify([Math.floor(Date.now() / 60_000), sessions, tmuxState, automationState, sourceState, forkPublicationState]);
}

function snapshotNeedsPublication(previousFingerprint, nextFingerprint, bridgeBindings = []) {
  return nextFingerprint !== previousFingerprint || (bridgeBindings || []).length > 0;
}

const arrayIds = new WeakMap();
let nextArrayId = 1;
const arrayId = value => {
  if (!Array.isArray(value)) return 0;
  if (!arrayIds.has(value)) arrayIds.set(value, nextArrayId++);
  return arrayIds.get(value);
};
let cardCache = new Map();
function publishedCards(sessions, rows) {
  const minute = Math.floor(Date.now() / 60_000);
  const next = new Map();
  const cards = sessions.map((session, index) => {
    const key = JSON.stringify([minute, rows[index], session.title, session.conversationTitle, session.statusDetail,
      arrayId(session.messages), arrayId(session.lifecycle), arrayId(session.executions)]);
    const cached = cardCache.get(session.id);
    const card = cached && cached.key === key ? cached.card : cardSession(session);
    next.set(session.id, { key, card });
    return card;
  });
  cardCache = next;
  return cards;
}

async function publishSnapshot(snapshot, sourceSnapshot) {
  if (stopping) return;
  const combinedSessions = [...snapshot.sessions, ...sourceSnapshot.sessions];
  const tmuxBase = tmuxMonitor.scan();
  const historyHomes = tmuxMonitor.historyHomes();
  monitor.setHistoryHomes(historyHomes);
  const tmux = linkAgentSessions(tmuxBase, combinedSessions);
  const processSnapshot = processMonitor.scan();
  const observedAt = Date.now();
  const observedSessions = applyRuntimePresence(combinedSessions, tmux, processSnapshot, observedAt, currentBridges);
  const sessions = enrichSessions(observedSessions, observedAt);
  const localKind = process.platform === 'win32' ? 'windows' : (process.platform === 'darwin' ? 'macos' : 'linux');
  const automations = scanCodexAutomationHomes({
    homes: [{ home: workerData.home, kind: localKind, distro: '', label: 'Local' }, ...historyHomes],
    now: new Date(snapshot.generatedAt),
  });
  const runtimeSnapshot = {
    generatedAt: snapshot.generatedAt,
    sessions,
    automations,
    summary: buildSummary(sessions, monitor.availability),
  };
  const bridgeBindings = inferredBridgeBindings(observedSessions);
  const forkBindingGuardSessionIds = forkBridgeBindingGuardSessionIds(observedSessions, currentBridges);
  const rows = sessions.map(sessionFingerprintRow);
  const nextFingerprint = fingerprint(
    runtimeSnapshot,
    tmux,
    automations,
    sourceSnapshot.statuses,
    forkBindingGuardSessionIds,
    currentBridges,
    rows,
  );
  // A transient host/persistence failure must not leave a proven fork child
  // permanently hidden after one delivery. Retry exact 1:1 proof bindings;
  // incomplete/ambiguous guard or provisional-bridge identity changes must
  // still publish once even when there is no binding to retry.
  if (!snapshotNeedsPublication(lastFingerprint, nextFingerprint, bridgeBindings)) {
    // The scan re-verified the published content. Refresh only its timestamp so
    // freshness checks (e.g. background badges) do not expire on quiet work.
    if (publishedSequence) parentPort.postMessage({ type: 'snapshot-fresh', sequence: publishedSequence, generatedAt: snapshot.generatedAt });
    return;
  }
  lastFingerprint = nextFingerprint;
  publishedSequence += 1;
  lastPublishedSessions = sessions;
  parentPort.postMessage({
    type: 'snapshot',
    bridgeBindings,
    forkBindingGuardSessionIds,
    snapshot: {
      sequence: publishedSequence,
      generatedAt: snapshot.generatedAt,
      sessions: publishedCards(sessions, rows),
      automations,
      summary: runtimeSnapshot.summary,
      sourcePlugins: sourceSnapshot.statuses,
      tmux,
      runtime: {
        localProcesses: processSnapshot.processes.length,
        bridgeProcesses: currentBridges.length,
        tmuxProcesses: tmux.summary.aiPanes,
      },
    },
  });
}

const publicationCoordinator = createSnapshotPublicationCoordinator({
  initialSourceSnapshot: {
    sessions: [],
    statuses: Array.isArray(workerData.sourcePluginStatuses) ? workerData.sourcePluginStatuses : [],
  },
  scanSource: () => sourcePluginHost.scan(),
  publish: publishSnapshot,
  onError(scope, error) {
    const diagnosticScope = scope === 'scan' ? 'source-plugin-scan' : 'monitor-snapshot-publish';
    reportRecoverableError(diagnosticScope, error);
    parentPort.postMessage({ type: 'recoverable-error', scope: diagnosticScope, message: String(error && error.message || error) });
  },
});

monitor.on('snapshot', snapshot => publicationCoordinator.observeCore(snapshot));

function publicDetailSession(stored, runtime) {
  const base = stored && runtime
    ? {
      ...stored,
      status: runtime.status,
      activityState: runtime.activityState,
      statusDetail: runtime.statusDetail,
      statusObserved: runtime.statusObserved,
      completionObserved: runtime.completionObserved === true,
      runtimePresence: runtime.runtimePresence || [],
      controlCapabilities: runtime.controlCapabilities,
      controlUnavailableReasons: runtime.controlUnavailableReasons || {},
      sourceControlCapabilities: runtime.sourceControlCapabilities,
    }
    : (stored || runtime);
  if (!base) return null;

  const authority = runtime || base;
  const session = enrichSession({
    ...base,
    comprehensionContractInjected: authority.comprehensionContractInjected === true,
    comprehension: cardSessionComprehension(authority),
  }, lastPublishedSessions, Date.now());
  // These fields are internal evidence used to decide whether the packet may
  // be promoted. Returning them through detail would expose an untrusted packet
  // candidate and make detail disagree with the fail-closed card projection.
  delete session.comprehensionCandidate;
  delete session.comprehensionOrigin;
  delete session.comprehensionContractObserved;
  delete session.comprehensionContractPromptFingerprints;
  delete session.comprehensionUserPromptFingerprints;
  delete session.comprehensionProvenanceOnly;
  return session;
}

parentPort.on('message', message => {
  if (!message) return;
  if (message.type === 'availability') monitor.setAvailability(message.availability || {});
  if (message.type === 'scan') {
    scheduleScan(0);
  }
  if (message.type === 'bridge-presence') {
    currentBridges = Array.isArray(message.bridges) ? message.bridges : [];
    monitor.setBridgePresence(currentBridges);
    monitor.setPinnedSessions([...currentBridges, ...currentCmuxSessions]);
    scheduleScan(0);
  }
  if (message.type === 'account-switches') {
    monitor.setAccountSwitches(message.records);
    scheduleScan(0);
  }
  if (message.type === 'cmux-sessions') {
    const next = Array.isArray(message.sessions) ? message.sessions : [];
    if (JSON.stringify(next) !== JSON.stringify(currentCmuxSessions)) {
      currentCmuxSessions = next;
      // Read exact live transcripts even when they fall outside recent history.
      // These are discovery pins, not synthetic managed terminal bridges.
      monitor.setPinnedSessions([...currentBridges, ...currentCmuxSessions]);
      scheduleScan(0);
    }
  }
  if (message.type === 'source-plugin-state') {
    sourcePluginHost.setRuntimeStatuses(message.statuses || []);
    for (const [pluginId, payload] of Object.entries(message.snapshots || {})) {
      sourcePluginHost.setExternalSnapshot(pluginId, payload);
    }
    scheduleScan(0);
  }
  if (message.type === 'detail') {
    const runtime = lastPublishedSessions.find(item => item.id === message.sessionId) || null;
    Promise.resolve(sourcePluginHost.owns(message.sessionId)
      ? sourcePluginHost.detail(message.sessionId)
      : monitor.detailSession(message.sessionId)).then(stored => {
      const session = publicDetailSession(stored, runtime);
      parentPort.postMessage({ type: 'detail-result', requestId: message.requestId, session });
    }).catch(error => {
      reportRecoverableError('source-plugin-detail', error);
      parentPort.postMessage({ type: 'detail-result', requestId: message.requestId, session: null, error: String(error && error.message || error) });
    });
  }
  if (message.type === 'stop') {
    stopping = true;
    publicationCoordinator.stop();
    scanScheduler.stop();
    monitor.stop();
    discoveryWatchers.forEach(watcher => watcher.close());
    Promise.resolve(sourcePluginHost.dispose()).finally(() => parentPort.postMessage({ type: 'stopped' }));
  }
});
monitor.start();
