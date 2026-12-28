'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { TerminalCollaboration } = require('../src/terminalCollaboration');
(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-summary-delivery-'));
  let now = Date.now(), providerName = 'codex', providerPid = 1100, hasProvider = true, uncertain = false, draft = '', text = '› Ask Codex to do anything\n  GPT-6 · test';
  const session = { id: 'terminal:chat', creationId: 'workspace:test', pid: 100, status: 'running', outputSequence: 1 };
  const writes = [], responses = [];
  const manager = { list: () => [session], get: async id => id === session.id ? session : null,
    rawWriteDeliverySupported: () => true,
    write: async (id, data, options) => { if (options.expectedOutputSequence !== undefined) assert.equal(options.expectedOutputSequence, session.outputSequence); writes.push({ id, data, options }); if (uncertain) throw Object.assign(Error('ack lost'), { deliveryState: 'unknown' }); },
    respond: async (id, key, options) => { if (key !== 'Escape') assert.equal(options.expectedOutputSequence, session.outputSequence); responses.push({ id, key, options }); } };
  const options = { directory, manager: () => manager, enableControl: false, now: () => now,
    activity: { observe: async () => new Map() }, completion: { observe: async () => ({ available: false }) },
    monitor: { scan: () => ({ available: true, processes: hasProvider ? [{ pid: providerPid, ancestorPids: [session.pid], provider: providerName }] : [] }) } };
  const c = new TerminalCollaboration(options);
  const sync = () => c.sync({ groups: [{ id: 'panel', cwd: directory, members: [session] }], frames: [{ id: session.id, creationId: session.creationId, outputSequence: session.outputSequence, text, inputDraft: draft }] });
  const request = (message = '안녕\n다음 줄') => ({ id: randomUUID(), groupId: 'panel', targetId: session.id, targetCreationId: session.creationId, targetProviderPid: providerPid, targetProvider: 'codex', message });
  try {
    await sync();
    const pending = request();
    draft = 'typed in terminal'; await sync();
    assert.deepEqual(await c.chatSend(pending), { deferred: true, reason: 'draft' }); assert.equal(writes.length, 0);
    draft = ''; text = '› \n• Working (esc to interrupt)'; await sync();
    text = '› Ask Codex to do anything'; await sync();
    const sent = await c.chatSend(pending); assert.equal(sent.ok, true);
    assert.equal(writes[0].data, '\x1b[200~안녕\n다음 줄\x1b[201~\r');
    assert.equal((await c.chatSend(pending)).job.id, sent.job.id); assert.equal(writes.length, 1);
    await assert.rejects(c.chatSend({ ...pending, message: 'different' }), /식별자/);
    // A long message goes (the transcript's 8000-character record is matched by its start); past 60000 it does not.
    await assert.rejects(c.chatSend(request('가'.repeat(60001))), /올바른 채팅 요청/);
    assert.equal(writes.length, 1);
    session.outputSequence++; text = '› 안녕\n다음 줄\n• 답변입니다\nWorked for 2s • 3:40 PM\n› Ask Codex to do anything'; await sync();
    assert.equal(c.jobs.get(pending.id).state, 'completed');
    const slash = request('/compact');
    assert.equal((await c.chatSend(slash)).ok, true, 'slash commands are still delivered to the AI CLI');
    await sync(); assert.equal(c.jobs.get(slash.id).state, 'running', 'a command is not released before its prompt returns');
    now += 3000; session.outputSequence++; await sync();
    assert.equal(c.jobs.get(slash.id).state, 'completed', 'a finished slash command no longer blocks later chat messages');
    const oldIdentity = request(); providerPid++; await sync();
    await assert.rejects(c.chatSend(oldIdentity), /세션이 바뀌/);
    // A process scan that misses the AI keeps the request queued; the renderer
    // ends it only when the AI session is really gone or replaced.
    hasProvider = false; await sync(); assert.deepEqual(await c.chatSend(request()), { deferred: true, reason: 'screen' }); hasProvider = true;
    await sync();
    await assert.rejects(c.chatSend({ ...request(), targetId: 'terminal:foreign' }), /같은 패널/);
    await assert.rejects(c.chatSend(request('\x1b[31m')), /올바른 채팅/);
    now += 11000; assert.deepEqual(await c.chatSend(request()), { deferred: true, reason: 'screen' }); await sync();
    uncertain = true; text = '› '; session.outputSequence++; await sync();
    const lost = request('no duplicate'); assert.equal((await c.chatSend(lost)).job.state, 'interrupted');
    const writeCount = writes.length; await c.chatSend(lost); assert.equal(writes.length, writeCount);
    const restored = new TerminalCollaboration(options); await restored.sync({ groups: [], frames: [] }); assert.equal(writes.length, writeCount);
    uncertain = false;
    text = 'Edited src/app.js\nWould you like to make the following edits?\n1. Yes, proceed (y)\n2. Yes, and don\'t ask again (a)\n3. No, and tell Codex what to do differently (esc)'; session.outputSequence++; await sync();
    const prompt = require('../renderer/terminal-prompt').detectPendingPrompt(text); assert(prompt);
    const approval = { ...request(), fingerprint: prompt.fingerprint, choiceId: 'proceed' };
    await assert.rejects(c.chatRespond({ ...approval, fingerprint: 'old' }), /승인 요청/); assert.equal(responses.length, 0);
    assert.equal((await c.chatRespond(approval)).ok, true); assert.equal(responses[0].key, 'y');
    await assert.rejects(c.chatRespond({ ...approval, choiceId: 'always' }), /이미 응답/); assert.equal(responses.length, 1);
    const old = request('old completed reply');
    c.jobs.set(old.id, { id: old.id, operation: 'chat', sourceId: session.id, targetId: session.id, groupId: 'panel',
      expectedCreationId: session.creationId, expectedProviderPid: providerPid, expectedProvider: 'codex', state: 'completed', answer: 'old result' });
    for (let i = 0; i < 80; i++) { const id = randomUUID(); c.jobs.set(id, { id, operation: 'chat', sourceId: session.id, targetId: session.id, state: 'completed' }); }
    text = '› Ask Codex to do anything'; session.outputSequence++;
    const roster = { groups: [{ id: 'panel', cwd: directory, members: [session] }], frames: [{ id: session.id, creationId: session.creationId, outputSequence: session.outputSequence, text }] };
    assert(!(await c.sync(roster)).jobs.some(job => job.id === old.id), 'old reply is outside the recent display window');
    assert.equal((await c.sync({ ...roster, chatJobs: [old] })).jobs.find(job => job.id === old.id).answer, 'old result', 'exact owned job lookup survives 80 newer jobs');
    const missing = request('unknown delivery');
    assert.equal((await c.sync({ ...roster, chatJobs: [missing] })).jobs.find(job => job.id === missing.id).state, 'interrupted', 'missing delivery is explicit, never fabricated completion');
    assert.equal((await c.sync({ ...roster, chatJobs: [{ ...old, targetId: 'foreign' }] })).jobs.some(job => job.id === old.id), false, 'foreign terminal cannot read an archived reply');
    assert.equal((await c.sync({ ...roster, chatJobs: [{ ...old, targetProviderPid: providerPid + 1 }] })).jobs.find(job => job.id === old.id).answer, undefined, 'wrong provider identity cannot expose the old reply');
    const monitor = c.monitor; c.monitor = { scan: () => ({ available: false, processes: [] }) };
    assert(!(await c.sync({ ...roster, chatJobs: [old] })).jobs.some(job => job.id === old.id && job.state === 'interrupted'), 'unavailable process observation cannot declare a replaced provider');
    c.monitor = monitor;
    // A scan that runs but misses the AI once must not mark a delivered message "not sent".
    hasProvider = false;
    assert.equal((await c.sync({ ...roster, chatJobs: [old] })).jobs.find(job => job.id === old.id)?.answer, 'old result', 'one scan without the AI keeps the delivered message');
    hasProvider = true;
    assert.equal((await c.sync({ ...roster, chatJobs: [old] })).jobs.find(job => job.id === old.id).answer, 'old result', 'the same AI seen again keeps it');
    assert.equal(writes.length, writeCount, 'status lookups never send or replay input');
    text = '› \n• Working (esc to interrupt)'; session.outputSequence++; await sync();
    const immediate = { ...request('send while busy'), sendNow: true };
    c.completion = { observe: async () => ({ available: true, state: 'working', requestId: 'busy' }) };
    assert.equal((await c.chatSend(immediate)).ok, true, 'explicit send bypasses busy readiness and running job queue');
    assert.equal(writes.at(-1).data, '\x1b[200~send while busy\x1b[201~\r');
    const immediateCount = writes.length;
    await c.chatSend(immediate); assert.equal(writes.length, immediateCount, 'immediate send remains idempotent');
    // A working AI repaints its spinner, so the captured frame's output
    // sequence is always behind the live one: explicit send still delivers.
    session.outputSequence += 3;
    const spinning = { ...request('send during spinner'), sendNow: true };
    assert.equal((await c.chatSend(spinning)).ok, true, 'send anyway tolerates output that moved on since the frame capture');
    assert.equal(writes.at(-1).data, '\x1b[200~send during spinner\x1b[201~\r');
    assert.equal(writes.at(-1).options.expectedOutputSequence, undefined, 'explicit send does not pin a sequence the spinner will have passed');
    // Typed while the AI works: it goes in now and the CLI takes it at the next gap.
    const mid = await c.chatSend(request('typed while working'));
    assert.equal(mid.ok, true); assert.equal(mid.job.midTurn, true); assert.equal(mid.job.immediate, true);
    assert.equal(writes.at(-1).data, '\x1b[200~typed while working\x1b[201~\r');
    assert.equal(writes.at(-1).options.expectedOutputSequence, undefined, 'a mid-turn send does not pin the spinner frame');
    await sync();
    draft = 'terminal draft'; await sync();
    assert.deepEqual(await c.chatSend({ ...request(), sendNow: true }), { deferred: true, reason: 'draft' }, 'send anyway preserves an existing terminal draft');
    draft = ''; text = "Would you like to make the following edits?\n1. Yes, proceed (y)\n2. Yes, and don't ask again (a)\n3. No, and tell Codex what to do differently (esc)"; session.outputSequence++; await sync();
    assert.deepEqual(await c.chatSend({ ...request(), sendNow: true }), { deferred: true, reason: 'prompt' }, 'send anyway cannot type a task into an approval menu');
    assert.equal(writes.length, immediateCount + 2, 'only the spinner-time explicit and mid-turn sends wrote');
    const stopIdentity = { groupId: 'panel', targetId: session.id, targetCreationId: session.creationId, targetProviderPid: providerPid, targetProvider: 'codex' };
    await assert.rejects(c.chatStop({ ...stopIdentity, targetProviderPid: providerPid + 1 }), /세션이 바뀌/, 'stop never reaches a replaced provider');
    const responseCount = responses.length;
    const stopped = await c.chatStop(stopIdentity);
    assert.equal(stopped.ok, true); assert.equal(responses.at(-1).key, 'Escape', 'stop sends exactly one Escape');
    assert.equal(responses.length, responseCount + 1);
    assert(stopped.stopped.includes(immediate.id) && c.jobs.get(immediate.id).state === 'stopped', 'the running request is marked stopped, not interrupted');
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'done' }) };
    await assert.rejects(c.chatStop(stopIdentity), /멈출 작업/, 'nothing running means no stray Escape');
    assert.equal(responses.length, responseCount + 1);
    const reloaded = new TerminalCollaboration(options); assert.equal(reloaded.jobs.get(immediate.id).state, 'stopped', 'a stopped job survives restart as stopped');
    // Claude wraps a bracketed paste in <pasted_content> tags in its log. The
    // finished reply must still release the queue instead of a 15-minute wait.
    draft = ''; text = '› Ask Codex to do anything'; session.outputSequence++; await sync();
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'before-paste', requestAt: now - 1000, completedAt: now - 500 }) };
    const pasted = request('@ElementCollection\n    @OrderColumn(name = "cell_order")\n    private List<Cell> cells;');
    assert.equal((await c.chatSend(pasted)).ok, true);
    now += 1000; const pasteFrame = text;
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'paste-turn', requestAt: now, completedAt: now + 10,
      request: `\n\n<pasted_content id="07fc">\n${pasted.message}\n</pasted_content>`, evidence: 'USER: paste\nASSISTANT: done' }) };
    text = pasteFrame; await sync();
    assert.equal(c.jobs.get(pasted.id).state, 'completed', 'a pasted request recorded inside <pasted_content> completes');
    // "Send anyway" while the AI works is absorbed into the running turn; its
    // completion after the send releases the job.
    c.completion = { observe: async () => ({ available: true, state: 'working', requestId: 'running-turn', requestAt: now - 5000 }) };
    const absorbed = { ...request('수정해서 커밋,배포까지 진행해줘'), sendNow: true };
    assert.equal((await c.chatSend(absorbed)).ok, true);
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'running-turn', requestAt: now - 5000, completedAt: now - 1, request: 'earlier', evidence: 'earlier' }) };
    await sync(); assert.equal(c.jobs.get(absorbed.id).state, 'running', 'a turn finished before the send is not its answer');
    now += 2000;
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'running-turn', requestAt: now - 7000, completedAt: now, request: 'earlier', evidence: 'USER: earlier\nASSISTANT: committed' }) };
    await sync(); assert.equal(c.jobs.get(absorbed.id).state, 'completed', 'the absorbing turn finishing after the send completes it');
    // An idle AI with a frame behind the live output waits for a current frame.
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'idle' }) };
    text = '› Ask Codex to do anything'; session.outputSequence++; await sync(); session.outputSequence++;
    assert.deepEqual(await c.chatSend(request('idle but stale')), { deferred: true, reason: 'screen' }, 'idle delivery still waits for a current frame');
    // Stop and send: one Escape ends the running turn, then the message goes in.
    c.interruptSettleMs = 0; await sync();
    text = '› \n• Working (esc to interrupt)'; session.outputSequence++; await sync();
    c.completion = { observe: async () => ({ available: true, state: 'working', requestId: 'long-turn' }) };
    const firstMid = await c.chatSend(request('first mid-turn note')); assert.equal(firstMid.job.midTurn, true);
    const beforeStop = responses.length, beforeWrite = writes.length;
    const forced = await c.chatSend({ ...request('stop and do this'), interrupt: true });
    assert.equal(forced.ok, true); assert.equal(forced.job.interrupted, true); assert.equal(forced.job.midTurn, false);
    assert.equal(responses.length, beforeStop + 1); assert.equal(responses.at(-1).key, 'Escape');
    assert.equal(writes.length, beforeWrite + 1); assert.equal(writes.at(-1).data, '\x1b[200~stop and do this\x1b[201~\r');
    assert.equal(c.jobs.get(firstMid.job.id).state, 'stopped', 'the turn it stopped marks its chat request stopped');
    text = '› Ask Codex to do anything'; session.outputSequence++; await sync();
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'idle-2' }) };
    for (const job of c.jobs.values()) if (job.state === 'running') job.state = 'completed';
    const idleForced = await c.chatSend({ ...request('nothing to stop'), interrupt: true });
    assert.equal(idleForced.ok, true); assert.equal(responses.length, beforeStop + 1, 'an idle AI gets no Escape');
    const automatic = request('automatic same turn');
    c.jobs.set(automatic.id, { id: automatic.id, operation: 'chat', sourceId: session.id, targetId: session.id, groupId: 'panel', request: automatic.message,
      state: 'running', sentAt: now - 10, baseline: 'running-turn', providerPid, creationId: session.creationId, provider: 'codex' });
    await sync(); assert.equal(c.jobs.get(automatic.id).state, 'running', 'only an explicit send-anyway may match the turn it was absorbed into');
    c.jobs.delete(automatic.id);
    // "멈추고 보내기" under a message sent mid-turn: the turn stops, that message stays,
    // and Codex (which puts it back in its input box) gets one Enter once a fresh frame shows it.
    c.completion = { observe: async () => ({ available: true, state: 'working', requestId: 'long-turn' }) };
    text = '› \n• Working (esc to interrupt)'; session.outputSequence++; await sync();
    const queuedMid = await c.chatSend(request('take this now'));
    assert.equal(queuedMid.job?.midTurn, true, JSON.stringify(queuedMid));
    const other = await c.chatSend(request('another one'));
    const kept = await c.chatStop({ ...stopIdentity, keepJobId: queuedMid.job.id });
    assert.equal(kept.kept, queuedMid.job.id); assert.equal(c.jobs.get(queuedMid.job.id).state, 'running', 'the kept message is not stopped');
    assert(kept.stopped.includes(other.job.id), 'other running messages stop as before');
    c.resubmitPollMs = 5;
    const writesBefore = writes.length;
    now += 1000; text = '› take this now\n  gpt-6 · ~/project'; session.outputSequence++; await sync();
    assert.equal(await c.resubmitting, true, 'a fresh frame with the message back in the box gets Enter');
    assert.deepEqual(writes.slice(writesBefore).map(write => write.data), ['\r']);
    assert.equal(writes.at(-1).options.deliveryId, `chat-resubmit:${queuedMid.job.id}`);
    const third = await c.chatSend(request('not back in the box'));
    c.resubmitPollMs = 1;
    await c.chatStop({ ...stopIdentity, keepJobId: third.job.id });
    now += 1000; text = '› '; session.outputSequence++; await sync();
    assert.equal(await c.resubmitting, false, 'no Enter when the box does not show the message');
    // An attached image: its path is pasted first and Enter follows separately, once
    // the AI has turned the path into an image (an Enter during that was dropped).
    for (const job of c.jobs.values()) if (['running', 'sending'].includes(job.state)) job.state = 'completed';
    c.completion = { observe: async () => ({ available: true, state: 'completed', requestId: 'idle-3' }) };
    c.imageSettleMs = 0; text = '› Ask Codex to do anything'; session.outputSequence++; await sync();
    const imageStart = writes.length;
    const image = await c.chatSend(request('what is this\n/Users/me/Library/Application Support/Whitebox/chat-attachments/image-0a1b2c3d.png'));
    assert.equal(image.ok, true, JSON.stringify(image));
    assert.deepEqual(writes.slice(imageStart).map(write => write.data), ['\x1b[200~what is this\n/Users/me/Library/Application Support/Whitebox/chat-attachments/image-0a1b2c3d.png\x1b[201~', '\r'], 'paste, then Enter on its own');
    assert.equal(writes.at(-1).options.deliveryId, `chat:${image.job.id}:enter`);
    const textStart = writes.length;
    for (const job of c.jobs.values()) if (['running', 'sending'].includes(job.state)) job.state = 'completed';
    session.outputSequence++; await sync();
    await c.chatSend(request('a path to notes.txt is not an image\n/Users/me/notes.txt'));
    assert.equal(writes.length, textStart + 1, 'a message without an image is one write with its Enter');
    // Claude: 멈추고 보내기 only while the message still waits ("Press up to edit
    // queued messages"); once its turn took the message in, no Escape is sent.
    for (const job of c.jobs.values()) if (['running', 'sending'].includes(job.state)) job.state = 'completed';
    providerName = 'claude'; providerPid += 1;
    const claudeIdentity = { ...stopIdentity, targetProviderPid: providerPid, targetProvider: 'claude' };
    const claudeRequest = message => ({ ...request(message), targetProviderPid: providerPid, targetProvider: 'claude' });
    c.completion = { observe: async () => ({ available: true, state: 'working', requestId: 'claude-turn' }) };
    text = '✢ Nucleating… (3s)\n─────────\n❯ \n─────────'; session.outputSequence++; await sync();
    const claudeMid = await c.chatSend(claudeRequest('BANANA please'));
    assert.equal(claudeMid.job?.midTurn, true, JSON.stringify(claudeMid));
    const escapesBefore = responses.length;
    c.queuedWaitMs = 60; c.queuedPollMs = 5;
    const taken = await c.chatStop({ ...claudeIdentity, keepJobId: claudeMid.job.id });
    assert.equal(taken.taken, true); assert.equal(responses.length, escapesBefore, 'no Escape once Claude took the message into its turn');
    assert.equal(c.jobs.get(claudeMid.job.id).state, 'running');
    text = '✢ Nucleating… (5s)\n─────────\n❯ Press up to edit queued messages\n─────────'; session.outputSequence++; await sync();
    const queuedStop = await c.chatStop({ ...claudeIdentity, keepJobId: claudeMid.job.id });
    assert.equal(queuedStop.ok, true); assert.equal(responses.length, escapesBefore + 1, 'one Escape while the message still waits');
    assert.equal(c.jobs.get(claudeMid.job.id).state, 'running', 'the waiting message is kept');
    // A turn that had just ended as Escape came: Claude puts the message back in its box.
    const claudeWrites = writes.length;
    now += 1000; text = '✻ Cogitated for 3s\n─────────\n❯ BANANA please\n─────────\n  ⏵⏵ auto mode on'; session.outputSequence++; await sync();
    assert.equal(await c.resubmitting, true, 'Claude gets one Enter when the message is back in its box');
    assert.deepEqual(writes.slice(claudeWrites).map(write => write.data), ['\r']);
    // The button came from a newer screen than main's: the screen that shows the
    // message waiting arrives while 멈추고 보내기 is on its way, and it is believed.
    text = '✢ Nucleating… (6s)\n─────────\n❯ \n─────────'; session.outputSequence++; await sync();
    c.queuedWaitMs = 2000;
    const racing = c.chatStop({ ...claudeIdentity, keepJobId: claudeMid.job.id });
    await new Promise(resolve => setTimeout(resolve, 30));
    text = '✢ Nucleating… (6s)\n─────────\n❯ Press up to edit queued messages\n─────────'; session.outputSequence++; await sync();
    const raced = await racing;
    assert.equal(raced.ok, true, JSON.stringify(raced)); assert.equal(responses.length, escapesBefore + 2, 'the Escape goes once the waiting message is on screen');
    assert.equal(c.jobs.get(claudeMid.job.id).state, 'running', 'and the message is still kept');
    await c.resubmitting;
    c.queuedWaitMs = 60;
    // 보내기 취소: a mid-turn message taken back from Claude's queue ends without an answer.
    text = '✢ Nucleating… (6s)\n─────────\n❯ Press up to edit queued messages\n─────────'; session.outputSequence++; await sync();
    const unsend = await c.chatSend(claudeRequest('PLUM later'));
    assert.equal(unsend.job.midTurn, true);
    await assert.rejects(c.chatCancel({ ...claudeIdentity, jobId: randomUUID() }), /찾지 못했/);
    assert.equal((await c.chatCancel({ ...claudeIdentity, jobId: unsend.job.id })).ok, true);
    assert.equal(c.jobs.get(unsend.job.id).state, 'stopped'); assert.equal(c.jobs.get(unsend.job.id).cancelled, true);
    assert.equal((await c.chatCancel({ ...claudeIdentity, jobId: unsend.job.id })).ok, false, 'a second cancel changes nothing');
    // A question Claude draws in the terminal: a chat message waits for it, and
    // the chat answers it with the option's number through the guarded respond.
    for (const job of c.jobs.values()) if (['running', 'sending'].includes(job.state)) job.state = 'completed';
    text = ['─'.repeat(40), ' ☐ Fruit ', '', 'Which fruit do you like?', '', '❯ 1. Apple', '     Crisp.', '  2. Banana', '     Soft.', '  3. Type something.', '─'.repeat(40), '  4. Chat about this', '', 'Enter to select · ↑/↓ to navigate · Esc to cancel'].join('\n');
    session.outputSequence++; await sync();
    const writesAtQuestion = writes.length;
    assert.deepEqual(await c.chatSend(claudeRequest('KIWI')), { deferred: true, reason: 'prompt' }, 'a message sent while a question is open waits');
    assert.equal(writes.length, writesAtQuestion, 'nothing typed into the open question');
    const choice = require('../renderer/terminal-prompt').detectChatPrompt(text);
    const respondsBefore = responses.length;
    assert.equal((await c.chatRespond({ ...claudeRequest(''), fingerprint: choice.fingerprint, choiceId: '2' })).ok, true);
    assert.equal(responses[respondsBefore].key, '2', 'the number key picks Banana');
    // A menu without numbers: arrows, then Enter only once the mark is on the chosen row.
    const menu = mark => ['▔'.repeat(40), '  This session belongs to another account', '', ...['Exit Claude Code', 'Change login', 'Copy and continue'].map((label, index) => `  ${index === mark ? '❯' : ' '} ${label}`)].join('\n');
    c.menuPollMs = 5; c.codeSettleMs = 1;
    now += 1000; text = menu(0); session.outputSequence++; await sync();
    const menuWrites = writes.length, menuResponds = responses.length;
    assert.deepEqual(await c.chatSend(claudeRequest('hello')), { deferred: true, reason: 'prompt' }, 'a chat message never lands on the menu');
    assert.equal(writes.length, menuWrites);
    const account = require('../renderer/terminal-prompt').detectChatPrompt(text);
    const pick = choiceId => c.chatRespond({ ...claudeRequest(''), fingerprint: account.fingerprint, choiceId });
    assert.equal((await pick('2')).ok, true);
    assert.deepEqual(writes.slice(menuWrites).map(write => write.data), ['\x1b[B']);
    assert.equal(responses.length, menuResponds, 'no Enter before the mark is seen on the row');
    await assert.rejects(pick('1'), /이미 응답/, 'a second click on the same drawing is refused');
    now += 1000; text = menu(1); session.outputSequence++; await sync();
    assert.equal(await c.choosing, true); assert.equal(responses.at(-1).key, 'Enter');
    now += 1000; text = menu(0); session.outputSequence++; await sync();
    const again = responses.length;
    assert.equal((await pick('3')).ok, true, 'the same menu can be answered when it comes again');
    now += 1000; text = '─────────\n❯ \n─────────'; session.outputSequence++; await sync();
    assert.equal(await c.choosing, false); assert.equal(responses.length, again, 'a menu that went away gets no Enter');
    // The sign-in code goes to the terminal and nowhere else.
    await assert.rejects(c.chatCode({ ...claudeRequest(''), code: 'SECRET-CODE-1' }), /받는 화면이 아니/);
    now += 1000; text = [' Use the URL below to sign in', 'https://claude.ai/oauth/authorize?a=b', '', ' Paste code here if prompted', ' ╭────╮', ' │    │', ' ╰────╯', ' Esc to go back'].join('\n'); session.outputSequence++; await sync();
    const codeWrites = writes.length;
    assert.equal((await c.chatCode({ ...claudeRequest(''), code: 'SECRET-CODE-1' })).ok, true);
    assert.deepEqual(writes.slice(codeWrites).map(write => write.data), ['\x1b[200~SECRET-CODE-1\x1b[201~', '\r']);
    await assert.rejects(c.chatCode({ ...claudeRequest(''), code: 'bad\ncode' }), error => !/bad/u.test(error.message));
    assert(!JSON.stringify([...c.jobs.values()]).includes('SECRET-CODE-1') && fs.readdirSync(directory).every(name => !fs.readFileSync(path.join(directory, name), 'utf8').includes('SECRET-CODE-1')), 'the code is kept nowhere');
    // Claude's finished sign-in waits on Enter alone: the app gives it once per
    // drawing, so a chat message is not held behind it.
    const continued = responses.length;
    now += 1000; text = ['  Login', '', '  Logged in as one@example.com', '', '  ✔ Login successful. Press Enter to continue…'].join('\n'); session.outputSequence++; await sync();
    assert.deepEqual(responses.slice(continued).map(item => item.key), ['Enter']);
    now += 1000; await sync();
    assert.equal(responses.length, continued + 1, 'one Enter for one drawing');
    now += 1000; text = '─────────\n❯ \n─────────'; session.outputSequence++; await sync();
    assert.equal(responses.length, continued + 1, 'nothing once it has gone');
    console.log('PASS summary chat guarded delivery: busy/draft queue, Unicode, exact AI/session, foreign/shell rejection, no duplicate/restart/unknown replay, current approval and duplicate-choice guard, unsend, open question waits and is answered by number');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
