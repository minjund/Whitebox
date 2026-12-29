// Whitebox phone page: every Claude and Codex terminal as a conversation.
// The conversation is drawn by renderer/chat-render.js, the same code as the
// desktop chat panes. There is no terminal view: a message goes through the
// guarded chat send (while the AI works it goes in at once and is read at the
// next gap; "stop and send" ends the current turn first), "/" lists the AI's
// commands and skills, and an AI's question is shown as the screen's own
// words with a few keys to answer it. [Notify me] asks the computer to send a
// notification when AI work finishes or waits (src/phonePush.js); tapping it
// opens that chat.
const token = document.querySelector('meta[name="wb-token"]').content;
const $ = selector => document.querySelector(selector);
const POLL_MS = 1500;
// Motion (docs/MOTION.md, PHONE rows). Nothing waits for it, and without it
// (an old stored frame, an old browser) the page is simply drawn finished.
const M = window.WhiteboxMotion;
const fadeIn = node => M?.enter(node, { from: 'none' });
// Just before something is hidden or written over: a picture of it fades out
// while the node itself goes at once. Without that, it is simply gone.
const leave = node => M?.leave?.(node);
// For what keeps its place in the page: it fades in when it appears and leaves at once.
function reveal(element, on) {
  const appeared = on && element.hidden;
  element.hidden = !on;
  if (appeared) fadeIn(element);
  return appeared;
}
// A short line: new words fade in, the same words again do not.
function say(element, text) {
  if (!text && !element.hidden) leave(element);
  const news = Boolean(text) && (element.hidden || element.textContent !== text);
  element.textContent = text || ''; element.hidden = !text;
  if (news) fadeIn(element);
}

const lang = (navigator.language || 'ko').toLowerCase();
const LANG = lang.startsWith('ko') ? 'ko' : lang.startsWith('zh') ? 'zh' : 'en';
document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : LANG;
// Keyed by the Korean text, like the desktop's translations.
const STRINGS = {
  '작업 중': ['Working', '工作中'],
  '답을 기다림': ['Waiting for you', '等待回复'],
  '끝남': ['Done', '完成'],
  '쉬는 중': ['Idle', '空闲'],
  '확인 중': ['Checking', '确认中'],
  '연결 안 됨': ['Not connected', '未连接'],
  '열린 Claude·Codex 터미널이 없어요.': ['No Claude or Codex terminals are open.', '没有打开的 Claude 或 Codex 终端。'],
  '컴퓨터의 Whitebox 화면이 준비되지 않았어요. 앱이 켜져 있는지 확인하세요.': ['Whitebox on the computer is not ready. Check that the app is open.', '电脑上的 Whitebox 尚未就绪，请确认应用已打开。'],
  '컴퓨터에 연결할 수 없어요. Whitebox와 Tailscale이 켜져 있는지 확인하세요. 다시 시도하는 중…': ['Cannot reach the computer. Check that Whitebox and Tailscale are on. Retrying…', '无法连接电脑。请确认 Whitebox 和 Tailscale 已打开。正在重试…'],
  '앱으로 설치': ['Install app', '安装应用'],
  '공유 버튼 › 홈 화면에 추가를 누르면 앱처럼 쓸 수 있어요.': ['Tap Share › Add to Home Screen to use this as an app.', '点按“共享” › “添加到主屏幕”即可像应用一样使用。'],
  '컴퓨터의 Whitebox 설정 › 원격에서 HTTPS를 켜면 앱으로 설치할 수 있어요.': ['Turn on HTTPS in Whitebox Settings › Remote on the computer to install this as an app.', '在电脑上的 Whitebox 设置 › 远程 中开启 HTTPS 后即可安装为应用。'],
  '보내기': ['Send', '发送'],
  'AI에게 보낼 메시지': ['Message to the AI', '发给 AI 的消息'],
  '멈추기': ['Stop', '停止'],
  '지금 작업을 멈출까요?': ['Stop the current work?', '要停止当前工作吗？'],
  '취소': ['Cancel', '取消'],
  '뒤로': ['Back', '返回'],
  '휴지통': ['Trash', '回收站'],
  '새로고침': ['Refresh', '刷新'],
  '휴지통이 비어 있어요.': ['Trash is empty.', '回收站为空。'],
  '휴지통을 불러오지 못했어요.': ['Could not load the trash.', '无法加载回收站。'],
  '휴지통으로 이동': ['Move to trash', '移到回收站'],
  '이 채팅을 휴지통으로 옮길까요?': ['Move this chat to the trash?', '要将此聊天移到回收站吗？'],
  '실행 중인 세션을 종료하고 컴퓨터의 휴지통에 기록을 보관합니다.': ['This stops the running session and keeps its record in the trash on the computer.', '这会结束正在运行的会话，并将记录保留在电脑的回收站中。'],
  '복원': ['Restore', '恢复'],
  '영구 삭제': ['Delete permanently', '永久删除'],
  '이 기록을 영구 삭제할까요?': ['Permanently delete this record?', '要永久删除此记录吗？'],
  '삭제한 기록은 복구할 수 없어요.': ['Deleted records cannot be restored.', '已删除的记录无法恢复。'],
  '컴퓨터의 휴지통으로 옮겼어요.': ['Moved to the trash on the computer.', '已移到电脑的回收站。'],
  '컴퓨터에 보관 기록을 복원했어요.': ['Restored the archived record on the computer.', '已在电脑上恢复存档记录。'],
  '기록을 영구 삭제했어요.': ['Permanently deleted the record.', '已永久删除记录。'],
  '처리 결과를 확인하지 못했어요. 목록을 새로고침해 주세요.': ['Could not confirm the result. Refresh the list to check.', '无法确认操作结果，请刷新列表查看。'],
  'AI가 답을 기다려요. 화면 내용을 보고 키를 눌러 답하세요.': ['The AI is waiting for you. Read the screen below and answer with a key.', 'AI 正在等待回复。请查看下方画面并按键回答。'],
  'AI가 꺼져 있어요. 지난 대화만 볼 수 있어요.': ['The AI is not running. Only the earlier conversation is shown.', 'AI 未运行，只能查看之前的对话。'],
  '대화를 불러오는 중…': ['Loading the conversation…', '正在加载对话…'],
  '이 터미널의 대화 기록을 아직 찾지 못했어요.': ["This terminal's conversation log was not found yet.", '尚未找到此终端的对话记录。'],
  '아직 대화가 없어요. 아래에 첫 요청을 써 보세요.': ['No conversation yet. Write the first request below.', '还没有对话。请在下方写下第一个请求。'],
  '이 컴퓨터': ['This computer', '这台电脑'],
  '{c}의 Whitebox 열기': ['Open Whitebox on {c}', '打开 {c} 上的 Whitebox'],
  '이전 대화 더 보기': ['Show earlier messages', '查看更早的对话'],
  '이전 대화를 불러오는 중…': ['Loading earlier messages…', '正在加载更早的对话…'],
  '이전 대화를 불러오지 못했어요 · 다시 시도': ['Could not load earlier messages · Try again', '未能加载更早的对话 · 重试'],
  '대화 시작': ['Start of the conversation', '对话开始'],
  '여기서 새 대화를 시작했어요': ['A new conversation started here', '从这里开始了新对话'],
  '앞 작업이 끝나면 보낼게요': ['Sends when the current work finishes', '当前工作结束后发送'],
  '쓰던 글이 입력창에 있어서 기다려요': ['Waiting: the AI input has unsent text', '等待中：输入框中有未发送的文字'],
  'AI의 질문에 먼저 답해 주세요': ["Answer the AI's question first", '请先回答 AI 的问题'],
  'AI가 켜지면 보낼게요': ['Sends once the AI is up', 'AI 启动后发送'],
  '모델': ['Model', '模型'],
  '모델 바꾸기': ['Change model', '更换模型'],
  '모델 바꾸기 · 지금 {model}': ['Change model · now {model}', '更换模型 · 当前 {model}'],
  '작업이 끝나면 모델을 바꿀 수 있어요': ['You can change the model when the work is done', '工作结束后可以更换模型'],
  '터미널 상태를 확인하는 중이에요': ['Checking the terminal', '正在确认终端状态'],
  '보낼 차례를 기다려요': ['Waiting to send', '等待发送'],
  '보내는 중…': ['Sending…', '正在发送…'],
  '보냈어요': ['Sent', '已发送'],
  '보내지 못했어요': ['Not sent', '未能发送'],
  '다시 보내기': ['Send again', '重新发送'],
  '지우기': ['Remove', '删除'],
  'AI 세션이 바뀌어서 보내지 않았어요.': ['Not sent: the AI session changed.', '未发送：AI 会话已更改。'],
  '메시지가 너무 길어요. 60000자 이하로 나눠 보내 주세요.': ['The message is too long. Send at most 60000 characters at a time.', '消息太长，请分成 60000 字以内发送。'],
  '멈추지 못했어요': ['Could not stop', '未能停止'],
  '키를 보내지 못했어요': ['Could not send the key', '未能发送按键'],
  'AI가 답을 기다려요. 아래에서 답을 고르세요.': ['The AI is waiting for you. Choose an answer below.', 'AI 正在等待回复。请在下方选择回答。'],
  '다음 질문으로': ['Next question', '下一个问题'],
  'AI가 묻고 있어요. 답을 고르세요.': ['The AI is asking. Choose an answer.', 'AI 正在提问。请选择回答。'],
  '답 보내기': ['Send answer', '发送回答'],
  '답을 보내지 못했어요': ['Could not send the answer', '未能发送回答'],
  '아래 입력창에 답을 써서 보내세요.': ['Type your answer in the box below and send it.', '请在下方输入框中写下回答并发送。'],
  '작업을 멈추고 보내는 중…': ['Stopping the work and sending…', '正在停止工作并发送…'],
  '작업을 멈추고 보냈어요': ['Stopped the work and sent', '已停止工作并发送'],
  '작업 중에 넣었어요 · AI가 틈이 나면 읽어요': ['Sent while working · the AI reads it at its next pause', '已在工作中发送 · AI 会在下一个间隙读取'],
  '멈추고 보내기': ['Stop and send', '停止并发送'],
  '백그라운드': ['Background', '后台'],
  '백그라운드에서 {n}개 돌고 있어요': ['{n} running in the background', '{n} 个在后台运行'],
  '도움 AI': ['Helper AI', '辅助 AI'],
  '명령': ['Command', '命令'],
  '모니터': ['Monitor', '监视'],
  '외 {n}개': ['{n} more', '另外 {n} 个'],
  'AI에게 보낼 메시지 · / 명령·스킬': ['Message to the AI · / commands and skills', '发给 AI 的消息 · / 命令和技能'],
  '맞는 명령이나 스킬이 없어요': ['No matching command or skill', '没有匹配的命令或技能'],
  '기본 명령': ['Built-in', '内置命令'],
  '스킬': ['Skill', '技能'],
  '플러그인': ['Plugin', '插件'],
  '내 명령': ['My command', '我的命令'],
  '프로젝트 명령': ['Project command', '项目命令'],
  '새 세션': ['New session', '新会话'],
  '프로젝트 없음': ['No project', '无项目'],
  '방금 시작': ['Just started', '刚开始'],
  '{n}분째': ['{n} min', '{n} 分钟'],
  '{h}시간 {m}분째': ['{h} h {m} min', '{h} 小时 {m} 分钟'],
  '일하는 AI가 없어요': ['No AI is working', '没有正在工作的 AI'],
  '{n}개 일하는 중': ['{n} busy', '{n} 个在工作'],
  '이 패널에 새 세션 열기': ['Open a new session in this panel', '在此面板中打开新会话'],
  '아직 Claude·Codex가 없어요.': ['No Claude or Codex here yet.', '这里还没有 Claude 或 Codex。'],
  '컴퓨터에 열린 패널이 없어요. 컴퓨터에서 패널을 먼저 만드세요.': ['No panels are open on the computer. Create one there first.', '电脑上没有打开的面板。请先在电脑上创建一个。'],
  '{p}를 시작하는 중…': ['Starting {p}…', '正在启动 {p}…'],
  '새 세션을 열지 못했어요': ['Could not open a new session', '未能打开新会话'],
  '알림 받기': ['Notify me', '接收通知'],
  '알림 켜짐': ['Notifications on', '通知已开启'],
  '휴대폰 설정에서 이 앱의 알림을 허용해 주세요.': ['Allow notifications for this app in the phone settings.', '请在手机设置中允许此应用的通知。'],
  '알림을 켜지 못했어요': ['Could not turn on notifications', '未能开启通知'],
  '푸시 서버가 답하지 않아요. 잠시 뒤 다시 눌러 보세요.': ['The push service did not answer. Try again in a moment.', '推送服务没有响应，请稍后再试。'],
  '알림을 껐어요. 다시 누르면 켜져요.': ['Turned off. Tap again to turn on.', '已关闭。再次点按即可开启。'],
  '파일·사진 첨부': ['Attach files or photos', '附加文件或照片'],
  '첨부 빼기': ['remove', '移除'],
  '파일은 한 번에 10개까지 첨부할 수 있어요.': ['Attach up to 10 files at a time.', '一次最多附加 10 个文件。'],
  '20MB보다 큰 파일은 첨부할 수 없어요.': ['Files over 20MB cannot be attached.', '不能附加超过 20MB 的文件。'],
  '파일을 컴퓨터로 올리는 중… {i}/{n}': ['Uploading files to the computer… {i}/{n}', '正在把文件上传到电脑… {i}/{n}'],
  '첨부한 파일을 올리지 못했어요': ['Could not upload the attached files', '未能上传附加的文件'],
  // chat-render.js
  '파일 {n}개 편집': ['Files edited: {n}', '编辑了 {n} 个文件'],
  '생각': ['Thinking', '思考'],
  '생각 {n}번': ['Thought {n} times', '思考了 {n} 次'],
  '결과': ['Result', '结果'],
  '출력 없음': ['No output', '没有输出'],
  'Claude 계정을 {from}에서 {to}로 바꿨어요': ['Claude account changed from {from} to {to}', 'Claude 账号已从 {from} 更换为 {to}'],
  '기본 프로필': ['Default profile', '默认配置'],
  '결과 (실패)': ['Result (failed)', '结果（失败）'],
  '아직 결과가 없어요': ['No result yet', '还没有结果'],
  '전체 내용을 불러오는 중…': ['Loading everything…', '正在加载全部内容…'],
  '전체 내용을 불러오지 못했어요 · 다시 열어 보세요': ['Could not load everything · open it again', '无法加载全部内容 · 请重新打开'],
  '너무 길어서 앞부분만 보여요': ['Too long; showing the start', '内容太长，只显示开头'],
  '자': [' characters', ' 个字符'],
  '명령 {n}개 실행': ['Commands run: {n}', '运行了 {n} 条命令'],
  '파일 {n}개 읽음': ['Files read: {n}', '读取了 {n} 个文件'],
  '{n}회 검색': ['Searches: {n}', '搜索了 {n} 次'],
  '기타 도구 {n}개': ['Other tools: {n}', '其他工具 {n} 个'],
  '도구': ['Tool', '工具'],
  '추가 세부 정보가 없어요': ['No further details', '没有更多详情'],
  '이전 대화 요약': ['Earlier conversation summary', '之前的对话摘要'],
  '접기': ['Collapse', '收起'],
  '더 보기': ['Show more', '显示更多'],
  '복사': ['Copy', '复制'],
  '작업 자세히 보기': ['Show the work', '查看工作详情'],
  '답 복사': ['Copy answer', '复制回答'],
};
const t = key => LANG === 'ko' ? key : (STRINGS[key]?.[LANG === 'en' ? 0 : 1] ?? key);
const esc = value => String(value ?? '').replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let trashBusy = false, trashRead = 0, trashItems = [];
// An opened tool or thinking row reads its whole text from the computer.
const render = window.WhiteboxChatRender({ t, esc,
  loadDetail: (id, rowId) => api(`/api/chat/detail?${new URLSearchParams({ surface_id: id, row: rowId })}`),
  onDetail: id => { if (current?.id === id) { lastHtml = ''; draw(); } } });

function stateOf(terminal) {
  const state = String(terminal.state || '');
  if (state === 'working' || state === 'running') return { kind: 'working', label: t('작업 중') };
  if (/wait|input|question|permission|needs/.test(state)) return { kind: 'waiting', label: t('답을 기다림') };
  // The answer is over; only work it left running on its own goes on.
  if (Number(terminal.background) > 0 && ['idle', 'completed', 'done'].includes(state)) return { kind: 'background', label: t('백그라운드') };
  if (state === 'completed' || state === 'done') return { kind: 'done', label: t('끝남') };
  if (state === 'idle') return { kind: 'idle', label: t('쉬는 중') };
  // The computer could not tell this time; never call that idle.
  return { kind: 'unknown', label: t('확인 중') };
}

async function api(path, body, timeout = 10000) {
  // A computer that is off does not answer at all over Tailscale; give up and retry instead of hanging.
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-whitebox-token': token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout?.(timeout)
  });
  const value = await response.json().catch(() => ({}));
  // The page was kept on the phone while Whitebox restarted with a new token: load the current page once.
  if (response.status === 401) reloadOnce();
  if (!response.ok) throw new Error(value.error || String(response.status));
  return value;
}
function reloadOnce() {
  let last = 0;
  try { last = Number(sessionStorage.getItem('wb-reloaded')) || 0; } catch {}
  if (Date.now() - last < 30000) return;
  try { sessionStorage.setItem('wb-reloaded', String(Date.now())); } catch {}
  location.reload();
}

// --- Computers: this user's other computers whose Whitebox phone page answers.
// Tapping one opens that computer's own page (it admits the phone itself).
// The bar stays when a computer stops answering: one seen before stays listed
// as not connected, and while this computer cannot be reached the phone still
// shows the ones it knew, so another computer can be opened.
const COMPUTERS_KEY = 'wb-computers', COMPUTER_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const computerUrl = url => /^https?:\/\/[^/]+$/u.test(String(url || ''));
let computersTimer = 0;
function knownComputers() {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPUTERS_KEY) || '{}');
    return { self: String(saved.self || ''), computers: (Array.isArray(saved.computers) ? saved.computers : [])
      .filter(item => item && computerUrl(item.url) && typeof item.name === 'string' && Date.now() - Number(item.seen) < COMPUTER_KEEP_MS) };
  } catch { return { self: '', computers: [] }; }
}
async function loadComputers() {
  const known = knownComputers();
  let result = null;
  try { result = await api('/api/computers'); } catch {}
  const answering = (result?.computers || []).filter(item => computerUrl(item.url) && item.name);
  const now = Date.now();
  // The same computer by name; its newest address wins.
  const byName = new Map(known.computers.map(item => [item.name, { ...item, on: false }]));
  for (const item of answering) byName.set(item.name, { name: item.name, url: item.url, seen: now, on: true });
  const self = result?.self?.name || known.self;
  if (self) byName.delete(self);
  const computers = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (result) {
    try { localStorage.setItem(COMPUTERS_KEY, JSON.stringify({ self, computers: computers.map(({ name, url, seen }) => ({ name, url, seen })) })); } catch {}
  }
  const nav = $('#computers');
  const seen = new Map([...nav.querySelectorAll('.computer')].map(node => [node.dataset.name, node.className]));
  const write = () => writeComputers(nav, computers, result, self);
  if (!computers.length && !nav.hidden) leave(nav);
  if (M) M.update(nav, { items: '.computer', key: node => node.dataset.name, scope: 'computers', from: 'none', leave: computers.length > 0 }, write);
  else write();
  for (const node of nav.querySelectorAll('.computer')) if (seen.has(node.dataset.name) && seen.get(node.dataset.name) !== node.className) fadeIn(node);
}
function writeComputers(nav, computers, result, self) {
  nav.replaceChildren();
  nav.hidden = !computers.length;
  if (!computers.length) return;
  // on: answering, off: not answering, null: unknown (this computer could not ask).
  const chip = (element, name, on) => {
    element.className = on === null ? 'computer is-unknown' : on ? 'computer' : 'computer is-off';
    element.dataset.name = name;
    element.textContent = on === false ? `${name} · ${t('연결 안 됨')}` : name;
    return element;
  };
  const here = chip(document.createElement('span'), self || t('이 컴퓨터'), Boolean(result));
  here.setAttribute('aria-current', 'page');
  nav.append(here);
  for (const computer of computers) {
    const link = chip(document.createElement('a'), computer.name, result ? computer.on : null);
    link.href = computer.url;
    link.title = t('{c}의 Whitebox 열기').replace('{c}', computer.name);
    nav.append(link);
  }
}

// --- List: Claude and Codex terminals only.
let listTimer = 0, listLoading = false;
function notice(text) { say($('#notice'), text); }
async function loadList() {
  if (listLoading) return;
  listLoading = true;
  try {
    const { panels } = await api('/api/list');
    notice('');
    renderList(panels || []);
    if (opening && !$('#list').hidden) openFromList(opening);
  } catch (error) {
    notice(/not ready/i.test(error.message) ? t('컴퓨터의 Whitebox 화면이 준비되지 않았어요. 앱이 켜져 있는지 확인하세요.') : t('컴퓨터에 연결할 수 없어요. Whitebox와 Tailscale이 켜져 있는지 확인하세요. 다시 시도하는 중…'));
  } finally { listLoading = false; }
}
let lastPanels = [], choosing = '', creating = false;
// Panels grouped under their project, in the computer's order (rows never
// move on their own); a panel outside any project goes under "프로젝트 없음".
function projectsOf(panels) {
  const projects = [];
  for (const panel of panels) {
    const key = panel.projectId || `panel:${panel.id}`;
    let project = projects.find(item => item.key === key);
    if (!project) projects.push(project = { key, name: panel.projectId ? panel.project || t('프로젝트 없음') : panel.name || 'Panel', none: Boolean(panel.projectId) && !panel.project, panels: [] });
    project.panels.push(panel);
  }
  return projects;
}
// How long the current turn has run, by the computer's clock.
function elapsed(since) {
  const minutes = Math.floor((Date.now() - Number(since)) / 60000);
  if (!(Number(since) > 0) || minutes < 0) return '';
  if (minutes < 1) return t('방금 시작');
  if (minutes < 60) return t('{n}분째').replace('{n}', minutes);
  return t('{h}시간 {m}분째').replace('{h}', Math.floor(minutes / 60)).replace('{m}', minutes % 60);
}
function renderSummary(panels) {
  const summary = $('#summary'), terminals = panels.flatMap(panel => panel.terminals);
  const working = terminals.filter(item => stateOf(item).kind === 'working').length;
  const waiting = terminals.filter(item => stateOf(item).kind === 'waiting').length;
  const background = terminals.filter(item => stateOf(item).kind === 'background').length;
  summary.hidden = !terminals.length;
  summary.classList.toggle('has-waiting', waiting > 0);
  summary.classList.toggle('is-quiet', !working && !waiting);
  const before = summary.textContent;
  summary.textContent = !working && !waiting && !background ? t('일하는 AI가 없어요')
    : [working && `${t('작업 중')} ${working}`, waiting && `${t('답을 기다림')} ${waiting}`, background && `${t('백그라운드')} ${background}`].filter(Boolean).join(' · ');
  // Counts that really changed while the list was being looked at.
  if (summaryVisit === listVisit) M?.value?.(summary, before);
  summaryVisit = listVisit;
}
let summaryVisit = -1, introduced = false;
// Each visit to the list is another picture: what changed while away is not played.
let listVisit = 0, rowKinds = { visit: -1, kinds: new Map() };
const listKey = node => node.dataset.empty ? `empty:${node.dataset.empty}` : node.dataset.surface ? `surface:${node.dataset.surface}` : node.dataset.pick ? `pick:${node.dataset.pick}`
  : node.dataset.panel ? `panel:${node.dataset.panel}` : `project:${node.dataset.project}`;
function renderList(panels) {
  lastPanels = panels;
  renderSummary(panels);
  const root = $('#panels');
  const write = () => writeList(root, panels);
  if (M) M.update(root, { items: '[data-project], [data-panel], [data-pick], [data-surface], [data-empty]', key: listKey, scope: listVisit,
    // The choice of a new session arrives button by button (below), so its row only fades.
    from: node => node.dataset.pick ? 'none' : 'above', leave: true, values: '.project-count' }, write);
  else write();
  // Once, when the page is opened.
  if (!introduced) { introduced = true; M?.stagger?.(root.querySelectorAll('.project-head, .panel-head, .row, .panel-empty, .empty'), { from: 'below' }); }
  // A terminal whose state changed shows the new mark softly.
  const seen = rowKinds.visit === listVisit ? rowKinds.kinds : new Map();
  const kinds = new Map(panels.flatMap(panel => panel.terminals).map(item => [item.id, stateOf(item).kind]));
  rowKinds = { visit: listVisit, kinds };
  for (const row of root.querySelectorAll('[data-surface]')) {
    const id = row.dataset.surface;
    if (seen.has(id) && seen.get(id) !== kinds.get(id)) fadeIn(row.querySelector('.chip, .state-text'));
  }
}
function writeList(root, panels) {
  root.replaceChildren();
  if (!panels.length) { const empty = document.createElement('p'); empty.className = 'empty'; empty.textContent = t('컴퓨터에 열린 패널이 없어요. 컴퓨터에서 패널을 먼저 만드세요.'); empty.dataset.empty = 'list'; root.append(empty); return; }
  for (const project of projectsOf(panels)) {
    const group = document.createElement('section');
    group.className = 'project';
    group.dataset.project = project.key;
    const head = document.createElement('div');
    head.className = 'project-head';
    const name = document.createElement('h2');
    name.textContent = project.name;
    name.classList.toggle('is-none', project.none);
    head.append(name);
    const busy = project.panels.flatMap(panel => panel.terminals).filter(item => ['working', 'waiting'].includes(stateOf(item).kind));
    if (busy.length) {
      const count = document.createElement('span');
      count.className = `project-count${busy.some(item => stateOf(item).kind === 'waiting') ? ' waiting' : ''}`;
      count.textContent = t('{n}개 일하는 중').replace('{n}', busy.length);
      head.append(count);
    }
    group.append(head);
    for (const panel of project.panels) group.append(panelSection(panel, project));
    root.append(group);
  }
}
function panelSection(panel, project) {
  const section = document.createElement('section');
  section.className = 'panel';
  section.dataset.panel = panel.id;
  const head = document.createElement('div');
  head.className = 'panel-head';
  const heading = document.createElement('h3');
  // The project already names it above; the panel shows its own name only.
  heading.textContent = project.key.startsWith('panel:') ? '' : panel.panel || panel.name || 'Panel';
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'add'; add.textContent = `+ ${t('새 세션')}`;
  add.setAttribute('aria-label', t('이 패널에 새 세션 열기'));
  add.setAttribute('aria-expanded', String(choosing === panel.id));
  add.addEventListener('click', () => {
    choosing = choosing === panel.id ? '' : panel.id;
    renderList(lastPanels);
    if (choosing) M?.stagger?.(document.querySelectorAll('#panels .new-pick button'), { from: 'left' });
  });
  head.append(heading, add);
  section.append(head);
  if (choosing === panel.id) {
    const pick = document.createElement('div');
    pick.className = 'new-pick';
    pick.dataset.pick = panel.id;
    for (const provider of ['claude', 'codex']) {
      const button = document.createElement('button');
      button.type = 'button'; button.dataset.provider = provider;
      button.textContent = provider === 'codex' ? 'Codex' : 'Claude';
      button.disabled = creating;
      button.addEventListener('click', () => newSession(panel, provider));
      pick.append(button);
    }
    section.append(pick);
  }
  if (!panel.terminals.length) { const none = document.createElement('p'); none.className = 'panel-empty'; none.textContent = t('아직 Claude·Codex가 없어요.'); none.dataset.empty = panel.id; section.append(none); }
  const label = [project.key.startsWith('panel:') ? '' : project.name, panel.panel || panel.name].filter(Boolean).join(' · ');
  for (const terminal of panel.terminals) {
    const state = stateOf(terminal);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `row is-${state.kind}`;
    row.dataset.surface = terminal.id;
    const name = document.createElement('span');
    name.className = 'name';
    const title = document.createElement('strong');
    title.textContent = terminal.title || terminal.provider || terminal.id;
    const meta = document.createElement('span');
    meta.textContent = [terminal.provider === 'codex' ? 'Codex' : 'Claude', state.kind === 'working' ? elapsed(terminal.since) : ''].filter(Boolean).join(' · ');
    name.append(title, meta);
    // Working and waiting rows carry a coloured label; the rest a quiet word.
    const status = document.createElement('span');
    status.className = ['working', 'waiting', 'background'].includes(state.kind) ? `chip ${state.kind}` : 'state-text';
    status.textContent = state.label;
    const chev = document.createElement('span');
    chev.className = 'chev';
    chev.textContent = '›';
    row.append(name, status, chev);
    row.addEventListener('click', () => openChat({ id: terminal.id, panelId: panel.id, panel: label, title: title.textContent, provider: terminal.provider }));
    section.append(row);
  }
  return section;
}
// A tapped notification names a terminal: open its chat once the list has it.
let opening = new URLSearchParams(location.search).get('open') || '';
if (opening) history.replaceState(null, '', location.pathname);
function openFromList(id) {
  for (const panel of lastPanels) {
    const terminal = panel.terminals.find(item => item.id === id);
    if (!terminal) continue;
    opening = '';
    openChat({ id: terminal.id, panelId: panel.id, panel: panel.name, title: terminal.title || terminal.provider || terminal.id, provider: terminal.provider });
    return;
  }
  opening = '';
}
// "+ 새 세션": a new Claude or Codex terminal in that panel, then its chat at once.
async function newSession(panel, provider) {
  if (creating) return;
  creating = true; renderList(lastPanels);
  try {
    const created = await api('/api/new', { panel_id: panel.id, provider });
    choosing = '';
    const name = provider === 'codex' ? 'Codex' : 'Claude';
    openChat({ id: created.surface_id, panelId: panel.id, panel: panel.name, title: `${name} · ${t('새 세션')}`, provider, startedAt: Date.now() });
  } catch (error) {
    notice(`${t('새 세션을 열지 못했어요')}: ${error.message}`);
  } finally { creating = false; if (!current) renderList(lastPanels); }
}
function showList() {
  closeChat();
  if ($('#phoneTrash')) $('#phoneTrash').hidden = true;
  if ($('#trashConfirm')?.open) $('#trashConfirm').close();
  $('#chat').hidden = true;
  listVisit += 1;
  // Back from a chat the list comes in from the left; the first list just is there.
  if ($('#list').hidden) { $('#list').hidden = false; M?.enter($('#list'), { from: 'left', duration: 'slow' }); }
  loadList();
  clearInterval(listTimer);
  listTimer = setInterval(loadList, 3000);
  loadComputers();
  clearInterval(computersTimer);
  computersTimer = setInterval(loadComputers, 30000);
  if (location.hash) history.replaceState(null, '', location.pathname);
}

// --- Chat
let unreachable = false;
let current = null, view = null, pollTimer = 0, polling = false, flushing = false, queue = [], lastHtml = '', pinned = true;
// Looks in a row that found no AI before the chat says it is off.
const OFF_AFTER = 3;
let misses = 0;
const WAIT = { working: '앞 작업이 끝나면 보낼게요', previous: '앞 작업이 끝나면 보낼게요', draft: '쓰던 글이 입력창에 있어서 기다려요',
  prompt: 'AI의 질문에 먼저 답해 주세요', screen: '터미널 상태를 확인하는 중이에요', connection: '터미널 상태를 확인하는 중이에요', starting: 'AI가 켜지면 보낼게요' };
// crypto.randomUUID needs a secure context; the page is plain http until the tailnet has HTTPS.
function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const same = (a, b) => render.sameMessage(a, b);

function openChat(target) {
  clearInterval(listTimer); clearInterval(computersTimer);
  current = target; view = null; queue = []; lastHtml = ''; pinned = true; misses = 0;
  chatVisit += 1; asked = ''; unreachable = false;
  drawn = { arrived: M?.arrivals(), moving: new Map(), place: null, ready: false, pending: new Map(), working: false, background: false, error: '' };
  drawFiles();
  $('#list').hidden = true;
  if ($('#phoneTrash')) $('#phoneTrash').hidden = true;
  if ($('#chat').hidden) { $('#chat').hidden = false; M?.enter($('#chat'), { from: 'right', duration: 'slow' }); }
  $('#chatTitle').textContent = target.title;
  $('#chatMeta').textContent = [target.panel, target.provider === 'codex' ? 'Codex' : 'Claude'].filter(Boolean).join(' · ');
  $('#log').innerHTML = `<div class="wb-chat-column"><p class="wb-chat-empty">${esc(t('대화를 불러오는 중…'))}</p></div>`;
  $('#question').hidden = true; $('#off').hidden = true; $('#stopConfirm').hidden = true; $('#stop').hidden = true;
  setOff(false);
  if (location.hash !== '#c') history.pushState(null, '', '#c');
  poll();
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, POLL_MS);
}
function closeChat() { clearInterval(pollTimer); current = null; view = null; queue = []; }

async function poll() {
  const target = current;
  if (!target || polling || document.hidden) return;
  polling = true;
  try {
    const held = view?.history || render.history.empty();
    const query = new URLSearchParams({ surface_id: target.id, revision: view?.revision || '', from: render.history.from(held) });
    const result = await api(`/api/chat?${query}`);
    if (current !== target) return;
    unreachable = false;
    const running = !result.available && result.reason === 'log' && result.providerPid > 0;
    const starting = !result.available && !running && target.startedAt && Date.now() - target.startedAt < 90000;
    if (running) {
      // The AI runs but its log is not there yet (a fresh session): it can be written to.
      view = { ...(view || {}), messages: view?.messages || [], off: false, starting: false, fresh: Boolean(target.startedAt), working: result.state === 'working',
        state: result.state, question: result.question || '', prompt: result.prompt || null, creationId: result.creationId, provider: result.provider, providerPid: result.providerPid, revision: '',
        // The computer falls back to the terminal's earlier transcripts, so no log at all means no conversation yet.
        error: '' };
      misses = 0;
    } else if (starting) {
      // A session just asked for from the phone: its AI is still starting.
      view = { messages: [], off: false, starting: true, working: false, state: '', question: '', error: '' };
    } else if (!result.available && result.reason !== 'session' && view && !view.off && ++misses < OFF_AFTER) {
      // One look that missed the AI (a process list caught mid-change) does not turn the chat off.
    } else if (!result.available) {
      // The AI exited or the terminal closed: keep what was read, read-only.
      view = { ...(view || { messages: [] }), off: true, working: false, state: '', question: '',
        error: view?.messages?.length ? '' : t('이 터미널의 대화 기록을 아직 찾지 못했어요.') };
    } else {
      misses = 0;
      const base = { off: false, error: '', working: result.working || result.state === 'working', state: result.state, question: result.question || '', prompt: result.prompt || null,
        background: Array.isArray(result.background) ? result.background : [], backgroundCount: Number(result.backgroundCount) || 0,
        held: Array.isArray(result.held?.questions) && typeof result.held.key === 'string' ? result.held : null,
        creationId: result.creationId, provider: result.provider, providerPid: result.providerPid, revision: result.revision };
      if (result.unchanged && view) view = { ...view, ...base };
      else {
        // Rows read back while this request was out stay.
        const history = render.history.live(view?.history || held, result);
        view = { ...base, history, messages: render.history.messages(history), waiting: result.waiting || [], model: typeof result.model === 'string' ? result.model.slice(0, 60) : '' };
      }
    }
    // A sent message leaves the queue once the conversation shows it, and so
    // does one reported as failed that reached the AI anyway.
    // The model chip's "/model" has done its part once the AI's menu is up (Codex does not log it).
    queue = queue.filter(item => !(item.state === 'sent' && item.model && (view.state === 'waiting' || Date.now() - item.sentAt > 10000)));
    queue = queue.filter(item => !(item.state === 'sent' && (shownInChat(item) || Date.now() - item.sentAt > (item.job?.midTurn ? 900000 : 120000) && !(view.waiting || []).some(row => same(row.text, item.text))) || delivered(item)));
  } catch (error) {
    if (current === target) unreachable = true;
    if (current === target) view = { ...(view || { messages: [] }), error: view?.messages?.length ? '' : String(error.message || error) };
  } finally {
    polling = false;
  }
  if (current === target) { draw(); flush(); }
}

// The own messages and held ones in the log, in order, as logHtml last wrote them.
let pendingShown = [];
function logHtml() {
  const parts = [];
  pendingShown = [];
  if (!view) parts.push(`<p class="wb-chat-empty">${esc(t('대화를 불러오는 중…'))}</p>`);
  else if (view.starting) parts.push(`<div class="wb-chat-working"><i aria-hidden="true"></i>${esc(t('{p}를 시작하는 중…').replace('{p}', current.provider === 'codex' ? 'Codex' : 'Claude'))}</div>`);
  else if (view.error) parts.push(`<p class="wb-chat-empty">${esc(view.error)}</p>`);
  else {
    // Earlier rows load as the chat is scrolled to the top, back to the first conversation.
    if (view.history) parts.push(render.history.topHtml(view.history));
    if (!view.messages.length) parts.push(`<p class="wb-chat-empty">${esc(t('아직 대화가 없어요. 아래에 첫 요청을 써 보세요.'))}</p>`);
    render.copies.set(current.id, []);
    const turns = render.turnsOf(view.messages);
    const sender = (view.provider || current.provider) === 'codex' ? 'Codex' : 'Claude';
    turns.forEach((turn, index) => parts.push(render.turnHtml(current.id, turn, view.working && index === turns.length - 1, sender)));
  }
  // Held by the AI but sent elsewhere (the computer), or before this page was reopened.
  const own = queue.filter(item => ['sending', 'sent'].includes(item.state)).map(item => item.text);
  for (const row of view?.working && view.waiting || []) {
    const at = own.findIndex(text => same(text, row.text));
    if (at >= 0) { own.splice(at, 1); continue; }
    pendingShown.push({ key: `waiting:${row.text}`, text: row.text, state: 'waiting' });
    parts.push(`<div class="wb-chat-msg is-user is-pending" data-state="waiting"><div class="wb-chat-bubble">${render.userTextHtml(row.text)}</div><div class="wb-chat-status">${esc(t('작업 중에 넣었어요 · AI가 틈이 나면 읽어요'))}</div></div>`);
  }
  for (const item of queue) {
    // A message the computer put off is offered again at each check. Shown as
    // "보내는 중…" for that moment, its line and buttons blinked at every check:
    // it keeps its waiting line, and its buttons wait (disabled) for the answer.
    const retrying = item.state === 'sending' && Boolean(item.reason) && !item.interrupt;
    const state = retrying ? 'queued' : item.state, off = retrying ? ' disabled' : '';
    const status = state === 'sending' ? t(item.interrupt ? '작업을 멈추고 보내는 중…' : '보내는 중…')
      : state === 'sent' ? t(item.job?.interrupted ? '작업을 멈추고 보냈어요' : item.job?.midTurn ? '작업 중에 넣었어요 · AI가 틈이 나면 읽어요' : '보냈어요')
      : state === 'failed' ? `${t('보내지 못했어요')} · ${item.error || ''}` : t(WAIT[item.reason] || '보낼 차례를 기다려요');
    const actions = state === 'failed' ? `<button type="button" data-retry="${esc(item.id)}">${esc(t('다시 보내기'))}</button><button type="button" data-discard="${esc(item.id)}">${esc(t('지우기'))}</button>`
      : state === 'queued' ? `${['draft', 'prompt', 'starting'].includes(item.reason) ? '' : `<button type="button" data-force="${esc(item.id)}"${off}>${esc(t('멈추고 보내기'))}</button>`}<button type="button" data-discard="${esc(item.id)}"${off}>${esc(t('취소'))}</button>` : '';
    pendingShown.push({ key: item.id, text: item.text, state });
    parts.push(`<div class="wb-chat-msg is-user is-pending" data-state="${esc(state)}"><div class="wb-chat-bubble">${render.userTextHtml(item.text)}</div><div class="wb-chat-status">${esc(status)}${actions}</div></div>`);
  }
  if (view?.working) parts.push(`<div class="wb-chat-working"><i aria-hidden="true"></i>${esc(t('작업 중'))}</div>`);
  parts.push(backgroundHtml(view));
  return `<div class="wb-chat-column">${parts.join('')}</div>`;
}

// Work the AI left running on its own, under the conversation: the answer
// above can be over while it goes on. Same card as the computer's chat.
const BACKGROUND_KIND = { agent: '도움 AI', command: '명령', monitor: '모니터' };
function backgroundHtml(view) {
  const items = view?.off ? [] : view?.background || [];
  if (!items.length) return '';
  const count = Math.max(items.length, view.backgroundCount || 0);
  const rows = items.map(item => {
    const since = Date.parse(item.startedAt) || 0;
    return `<li data-kind="${esc(item.kind)}"><span class="wb-chat-background-kind">${esc(t(BACKGROUND_KIND[item.kind] || '명령'))}</span><span class="wb-chat-background-label">${esc(item.label)}</span>${since ? `<time>${esc(elapsed(since))}</time>` : ''}</li>`;
  }).join('');
  const more = count > items.length ? `<li class="wb-chat-background-more">${esc(t('외 {n}개').replace('{n}', String(count - items.length)))}</li>` : '';
  return `<div class="wb-chat-background" role="status"><div class="wb-chat-background-head"><i aria-hidden="true"></i><span>${esc(t('백그라운드에서 {n}개 돌고 있어요').replace('{n}', String(count)))}</span></div><ul>${rows}${more}</ul></div>`;
}

// The log is written whole on every change, so what is new is told from what
// the last draw held. Opacity only: the reader's place and the bottom stay.
let chatVisit = 0, asked = '', drawn = null;
// Fades in the log, by name. `drawn.place(name)` finds the elements that show
// that thing now.
function startFade(name, play = fadeIn, at = 0) {
  const running = (drawn?.place?.(name) || []).filter(Boolean)
    .map(node => ({ node, animation: play(node) })).filter(item => item.animation);
  if (at) for (const { animation } of running) animation.currentTime = at;
  if (running.length) drawn.moving.set(name, { running, play });
  else drawn?.moving.delete(name);
}
// A redraw in the middle of a fade replaced the element: the new one goes on
// from where the old one was, never from the start.
function goOnFading() {
  for (const [name, fade] of drawn.moving) {
    const going = fade.running.filter(item => item.animation.playState === 'running');
    if (!going.length) { drawn.moving.delete(name); continue; }
    if (going.every(item => item.node.isConnected)) continue;
    const at = going[0].animation.currentTime;
    for (const { animation } of going) animation.cancel();
    startFade(name, fade.play, at);
  }
}
// Where each thing that can fade is, in the log as just written.
function logPlaces(column) {
  const rows = new Map();
  const turns = !view || view.error || view.starting ? [] : render.turnsOf(view.messages);
  column.querySelectorAll(':scope > .wb-chat-turn, :scope > .wb-chat-divider').forEach((node, index) => {
    const turn = turns[index];
    if (!turn) return;
    if (turn.divider) { rows.set(turn.divider.id, { node }); return; }
    const key = turn.user?.id || turn.rows[0]?.id;
    const user = node.querySelector(':scope > .wb-chat-msg.is-user, :scope > .wb-chat-compaction');
    if (user) rows.set(key, { node: user, text: turn.user.text, from: 'right' });
    // The first row of an answer brings the answer's bubble with it.
    node.querySelectorAll(':scope > .wb-chat-ai > .wb-chat-ai-bubble > :not(.wb-chat-footer)')
      .forEach((part, at) => rows.set(`${key}/${at}`, { node: at ? part : part.closest('.wb-chat-ai'), from: 'left' }));
  });
  const bubbles = column.querySelectorAll(':scope > .wb-chat-msg.is-pending');
  const pending = key => bubbles[pendingShown.findIndex(item => item.key === key)];
  const place = name => {
    const at = name.indexOf(':'), kind = name.slice(0, at), key = name.slice(at + 1);
    if (kind === 'row') return [rows.get(key)?.node];
    if (kind === 'pending') return [pending(key)];
    if (kind === 'border') return [pending(key)?.querySelector('.wb-chat-bubble')];
    if (kind === 'line') return [column.querySelector(`:scope > .${key}`)];
    if (kind === 'column') return [column];
    if (kind === 'step') {
      const cut = key.lastIndexOf('#');
      const head = [...column.querySelectorAll('[data-chat-toggle]')].find(node => node.dataset.chatToggle === key.slice(0, cut));
      return [head?.parentElement.querySelector(':scope > .wb-chat-rail')?.children[Number(key.slice(cut + 1))]];
    }
    // What an opened row shows, under its button, and the mark that turns on it.
    const head = [...column.querySelectorAll('[data-chat-toggle]')].find(node => node.dataset.chatToggle === key);
    if (kind === 'turn') return [head?.querySelector('.wb-chat-badge-chevron')];
    return head ? [...head.parentElement.children].filter(node => node !== head) : [];
  };
  return { rows, place };
}
function moveLog(log, older) {
  const was = drawn, column = log.firstElementChild;
  if (!M || !was || !column) return;
  M.keepBeat(log);
  const { rows, place } = logPlaces(column);
  was.place = place;
  const sent = [...was.pending.values()];
  // A message that was waiting and is now in the conversation has already arrived.
  const already = text => sent.some(item => same(item.text, text));
  // One still fading as it gets a new place (held by the AI, or logged) goes on there.
  for (const [name, fade] of was.moving) {
    if (!name.startsWith('pending:') || pendingShown.some(item => `pending:${item.key}` === name)) continue;
    const text = was.pending.get(name.slice(8))?.text;
    const held = pendingShown.find(item => same(item.text, text));
    const logged = [...rows].findLast(([, row]) => row.text && same(row.text, text));
    const next = held ? `pending:${held.key}` : logged ? `row:${logged[0]}` : '';
    was.moving.delete(name);
    if (next) was.moving.set(next, fade);
  }
  goOnFading();
  // The conversation's own rows, once it has been read (a session made here starts with none).
  if (view && !view.starting && (view.history || current.startedAt)) {
    const fresh = was.arrived(current.id, [...rows.keys()]);
    // Many at once is a picture read late (the phone slept), not messages arriving.
    if (!older && fresh.length <= 6) for (const key of fresh) {
      const { text, from = 'none' } = rows.get(key);
      if (!(text && already(text))) startFade(`row:${key}`, node => M.enter(node, { from }));
    }
  }
  pendingShown.forEach(item => {
    const before = was.pending.get(item.key);
    if (was.ready && !before && !already(item.text)) startFade(`pending:${item.key}`, node => M.enter(node, { from: 'right' }));
    else if (before && before.state !== 'failed' && item.state === 'failed') {
      startFade(`border:${item.key}`, bubble => M.play(bubble, [{ borderColor: 'transparent' }, { borderColor: getComputedStyle(bubble).borderColor }]));
    }
  });
  const working = column.querySelector(':scope > .wb-chat-working'), background = column.querySelector(':scope > .wb-chat-background');
  if (was.ready) {
    if (working && !was.working) startFade('line:wb-chat-working');
    if (background && !was.background) startFade('line:wb-chat-background');
  }
  // What was read takes the place of "loading".
  if (view && !was.ready) startFade('column:');
  const error = view?.error || '';
  if (error && error !== was.error) startFade('line:wb-chat-empty');
  Object.assign(was, { ready: Boolean(view), pending: new Map(pendingShown.map(item => [item.key, item])), working: Boolean(working), background: Boolean(background), error });
}
function draw() {
  if (!current) return;
  const log = $('#log'), html = logHtml();
  if (html !== lastHtml) {
    // Rows added above keep the reader's place: hold the distance from the bottom.
    const fromBottom = log.scrollHeight - log.scrollTop, keep = prepend;
    prepend = false;
    log.innerHTML = html; lastHtml = html;
    if (keep) log.scrollTop = log.scrollHeight - fromBottom;
    else if (pinned) log.scrollTop = log.scrollHeight;
    // A browser too old for part of this still has the finished page.
    try { moveLog(log, keep); } catch {}
  }
  const state = view?.off ? { kind: 'idle' } : stateOf({ state: view?.working ? 'working' : view?.state });
  // Writing the same names again does not restart the beat. Without the computer
  // nobody knows the AI still works, so the dot stops beating.
  $('#chatState').className = `dot ${state.kind}${unreachable ? ' is-lost' : ''}`;
  const question = $('#question');
  const held = view && !view.off ? view.held : null;
  const asks = Boolean(view && !view.off && (held || view.state === 'waiting' && view.question));
  // It arrives when it opens, and again for another question; the screen's own words changing is not one.
  const which = !asks ? '' : held ? held.key : (view.prompt?.choices || []).map(choice => choice.label).join('|');
  if (!asks && !question.hidden) leave(question);
  if (!reveal(question, asks) && asked && which && asked !== which) fadeIn(question);
  asked = which;
  for (const part of ['pre', '.keys']) question.querySelector(part).hidden = Boolean(held);
  drawHeld(question.querySelector('.held'), held);
  if (held) { question.querySelector(':scope > .choices').hidden = true; question.querySelector('strong').textContent = t('AI가 묻고 있어요. 답을 고르세요.'); }
  else if (!question.hidden) {
    const choices = view.prompt?.choices || [];
    question.querySelector('strong').textContent = t(choices.length ? 'AI가 답을 기다려요. 아래에서 답을 고르세요.' : 'AI가 답을 기다려요. 화면 내용을 보고 키를 눌러 답하세요.');
    const pre = question.querySelector('pre');
    if (pre.textContent !== view.question) { pre.textContent = view.question; pre.scrollTop = pre.scrollHeight; }
    // As many number keys as the screen has numbered rows: a question can have
    // more than three options (at least 1-3, at most 1-9).
    const numbers = question.querySelector('.numbers'), count = numberCount(view.question);
    if (numbers.childElementCount !== count) numbers.replaceChildren(...Array.from({ length: count }, (_, index) => {
      const button = document.createElement('button');
      button.type = 'button'; button.dataset.key = String(index + 1); button.textContent = String(index + 1);
      return button;
    }));
    // The dialog's own rows as buttons: a menu without numbers (Claude's folder
    // trust) cannot be answered with number keys, and Enter takes the marked row.
    const row = question.querySelector(':scope > .choices'), drawn = `${view.prompt?.fingerprint || ''}|${choices.map(choice => `${choice.label}${choice.checked ? '*' : ''}`).join('|')}`;
    row.hidden = !choices.length;
    if (row.dataset.drawn !== drawn) {
      row.dataset.drawn = drawn;
      row.replaceChildren(...choices.map(choice => {
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.choice = choice.id;
        button.textContent = choice.next ? t('다음 질문으로') : typeof choice.checked === 'boolean' ? `${choice.checked ? '☑' : '☐'} ${choice.label}` : choice.label;
        if (typeof choice.checked === 'boolean') button.setAttribute('aria-pressed', String(choice.checked));
        return button;
      }));
    }
  }
  const working = Boolean(view?.working && !view.off);
  reveal($('#stop'), working);
  reveal($('#force'), working);
  drawModel();
  if ($('#stop').hidden) closeStopConfirm();
  setOff(Boolean(view?.off));
}
// A question Whitebox's question hook holds (not on the screen yet): its
// options as buttons, answered as in the computer's popup. One question with
// one answer goes as soon as it is picked; otherwise "답 보내기" sends them.
const heldPicks = new Map();        // question key -> { [question]: Set of labels }
function drawHeld(box, held) {
  box.hidden = !held;
  if (!held) { delete box.dataset.drawn; return; }
  const picks = heldPicks.get(held.key) || {};
  const single = held.questions.length === 1 && !held.questions[0].multiSelect;
  const drawn = JSON.stringify([held.key, held.questions.map(question => [...(picks[question.question] || [])])]);
  if (box.dataset.drawn === drawn) return;
  box.dataset.drawn = drawn;
  box.replaceChildren(...held.questions.map((question, index) => {
    const part = document.createElement('div');
    part.className = 'held-q';
    if (question.header) { const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = question.header; part.append(chip); }
    const words = document.createElement('p'); words.textContent = question.question; part.append(words);
    const options = document.createElement('div'); options.className = 'choices';
    options.append(...question.options.map(option => {
      const button = document.createElement('button');
      const chosen = Boolean(picks[question.question]?.has(option.label));
      button.type = 'button'; button.dataset.heldQ = String(index); button.dataset.heldLabel = option.label;
      button.setAttribute('aria-pressed', String(chosen));
      button.textContent = `${question.multiSelect ? `${chosen ? '☑' : '☐'} ` : ''}${option.label}`;
      if (option.description && option.description !== option.label) { const small = document.createElement('small'); small.textContent = option.description; button.append(small); }
      return button;
    }));
    part.append(options);
    return part;
  }), ...(single ? [] : [(() => {
    const send = document.createElement('button');
    send.type = 'button'; send.className = 'held-send'; send.dataset.heldSend = '1'; send.textContent = t('답 보내기');
    send.disabled = !held.questions.every(question => picks[question.question]?.size);
    return send;
  })()]));
}
async function answerHeld(held) {
  const picks = heldPicks.get(held.key) || {};
  const answers = Object.fromEntries(held.questions.map(question => [question.question, [...(picks[question.question] || [])]]));
  try {
    await api('/api/chat/answer', { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId, key: held.key, answers });
    heldPicks.delete(held.key);
    setTimeout(poll, 600);
  } catch (error) { alertLine(`${t('답을 보내지 못했어요')}: ${error.message}`); }
}
function numberCount(screen) {
  const numbers = String(screen || '').split('\n').slice(-40).map(line => Number(/^\s*(?:[❯›>]\s*)?(\d)\.\s+\S/u.exec(line)?.[1]) || 0);
  return Math.min(9, Math.max(3, ...numbers));
}
let flash = { text: '', until: 0 };
function setOff(off) {
  const line = $('#off'), text = off ? t('AI가 꺼져 있어요. 지난 대화만 볼 수 있어요.') : progress || (Date.now() < flash.until ? flash.text : '');
  const appeared = Boolean(text) && line.hidden;
  if (!text && !line.hidden) leave(line);
  line.hidden = !text; line.textContent = text;
  if (appeared) fadeIn(line);
  $('#text').disabled = off; $('#send').disabled = off || !(view?.providerPid || view?.starting); $('#force').disabled = off || !view?.providerPid; $('#attach').disabled = off;
  const move = $('#trashMove');
  if (move) { move.hidden = off || !view?.creationId; move.disabled = trashBusy; }
}

// The model chip in the chat's top bar: the model this conversation uses now (from
// its own log). Pressing it sends "/model", so the AI's own model menu comes up as
// the question box's choices, answered as any other: the real list, as on the computer.
function modelBusy() {
  return !current || !view || view.off || !view.providerPid || view.working || view.state === 'waiting' || Boolean(view.held) || queue.some(item => item.state !== 'failed');
}
function drawModel() {
  const chip = $('#model');
  reveal(chip, Boolean(view && !view.off && view.providerPid > 0));
  if (chip.hidden) return;
  const name = view.model || '', busy = modelBusy();
  const label = name || t('모델'), title = busy ? t('작업이 끝나면 모델을 바꿀 수 있어요') : name ? t('모델 바꾸기 · 지금 {model}').replace('{model}', name) : t('모델 바꾸기');
  const text = chip.querySelector('span');
  if (text.textContent !== label) { const renamed = Boolean(text.textContent); text.textContent = label; if (renamed) fadeIn(text); }
  chip.title = title; chip.setAttribute('aria-label', title);
  chip.disabled = busy;
}
function pickModel() {
  if (modelBusy()) return;
  const target = { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId, provider_pid: view.providerPid, provider: view.provider };
  menu.close();
  queue.push({ id: uuid(), text: '/model', state: 'queued', reason: '', at: Date.now(), interrupt: false, target, model: true });
  pinned = true; draw(); flush();
}

async function submit({ interrupt = false } = {}) {
  const box = $('#text');
  let text = box.value.replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/gu, '').trim();
  const files = attachments.get(current?.id) || [];
  // A session just made from the phone takes its first message while its AI
  // starts; the message is tied to that AI once it is there (flush below).
  if ((!text && !files.length) || uploading || !current || !view || view.off || !(view.providerPid || view.starting)) return;
  const target = { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId || null, provider_pid: view.providerPid || null, provider: view.provider || current.provider };
  if (files.length) {
    // Each file is saved on the computer first; its path goes into the message,
    // and Claude and Codex open a path given in a request (an image as an image).
    // The text stays as typed while the files go up.
    uploading = true; box.readOnly = true; $('#compose').classList.add('is-saving');
    const paths = [];
    try {
      for (const [index, item] of files.entries()) {
        progressLine(t('파일을 컴퓨터로 올리는 중… {i}/{n}').replace('{i}', index + 1).replace('{n}', files.length));
        paths.push(await upload(item.file, item.name));
      }
    } catch (error) {
      progressLine(''); alertLine(`${t('첨부한 파일을 올리지 못했어요')}: ${error.message || error}`); return;
    } finally { uploading = false; box.readOnly = false; $('#compose').classList.remove('is-saving'); }
    progressLine('');
    // Left for another chat meanwhile: the files stay attached to this one, unsent.
    if (current?.id !== target.surface_id) return;
    text = [text, ...paths].filter(Boolean).join('\n');
    attachments.delete(target.surface_id); drawFiles();
  }
  if (text.length > 60000) { alertLine(t('메시지가 너무 길어요. 60000자 이하로 나눠 보내 주세요.')); return; }
  menu.close();
  queue.push({ id: uuid(), text, state: 'queued', reason: target.provider_pid ? '' : 'starting', at: Date.now(), interrupt, target });
  box.value = ''; box.style.height = '';
  pinned = true; draw(); flush();
}

// --- Files and photos attached to the next message, per terminal.
const MAX_FILES = 10, MAX_FILE_BYTES = 20 * 1024 * 1024;
const attachments = new Map();
let uploading = false;
function addFiles(files) {
  if (!current) return;
  const list = attachments.get(current.id) || [];
  for (const file of files) {
    if (list.length >= MAX_FILES) { alertLine(t('파일은 한 번에 10개까지 첨부할 수 있어요.')); break; }
    if (file.size > MAX_FILE_BYTES) { alertLine(`${file.name}: ${t('20MB보다 큰 파일은 첨부할 수 없어요.')}`); continue; }
    const item = { key: uuid(), file, name: file.name || 'image.jpg', size: file.size, image: /^image\//u.test(file.type), url: '' };
    list.push(item);
    if (item.image) thumbnail(file).then(url => { item.url = url; drawFiles(); }).catch(() => { item.image = false; drawFiles(); });
  }
  attachments.set(current.id, list);
  drawFiles();
}
// The page allows only data: images, so the preview is a small data: copy.
async function thumbnail(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.8);
}
const fileSize = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
function drawFiles() {
  const box = $('#files'), list = (current && attachments.get(current.id)) || [];
  const write = () => writeFiles(box, list);
  // The last file takes the row with it.
  if (!list.length && !box.hidden) leave(box);
  if (M) M.update(box, { items: '.wb-chat-file', key: node => node.querySelector('[data-unattach]')?.dataset.unattach, scope: chatVisit, from: 'none', leave: list.length > 0 }, write);
  else write();
}
function writeFiles(box, list) {
  box.hidden = !list.length;
  box.innerHTML = list.map(item => item.image
    ? `<div class="wb-chat-file is-image">${item.url ? `<img src="${esc(item.url)}" alt="${esc(item.name)}">` : ''}<button type="button" data-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`
    : `<div class="wb-chat-file"><i>${esc((item.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</i><span><b>${esc(item.name)}</b><small>${esc(fileSize(item.size))}</small></span><button type="button" data-unattach="${esc(item.key)}" aria-label="${esc(item.name)} ${esc(t('첨부 빼기'))}">×</button></div>`).join('');
}
// The file's own bytes, not JSON: up to 20MB, so a slow link gets minutes.
async function upload(file, name) {
  const response = await fetch('/api/chat/file', {
    method: 'POST',
    headers: { 'x-whitebox-token': token, 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(name) },
    body: file, cache: 'no-store', signal: AbortSignal.timeout?.(5 * 60 * 1000)
  });
  const value = await response.json().catch(() => ({}));
  if (response.status === 401) reloadOnce();
  if (!response.ok || !value.path) throw new Error(value.error || String(response.status));
  return value.path;
}
let progress = '';
function progressLine(text) { progress = text; setOff(Boolean(view?.off)); }
// A /clear (/new, /reset, /resume) is shown as the new-conversation line, not as
// a message: its bubble goes when a divider newer than the one at sending comes.
const lastDivider = messages => (messages || []).findLast(message => message.role === 'divider')?.id || '';
const resetsConversation = text => /^\/(clear|reset|new|resume)$/iu.test(String(text || '').trim());
function shownInChat(item) {
  if (typeof item.divider === 'string' && resetsConversation(item.text) && lastDivider(view?.messages) && lastDivider(view?.messages) !== item.divider) return true;
  return (view?.messages || []).some(message => message.role === 'user' && same(message.text, item.text) && Date.parse(message.timestamp) >= item.at - 5000);
}
// A send that failed on the way back (the phone gave up waiting) can still have
// reached the AI: shown in the conversation or held by the AI, it was delivered.
// Before this it showed twice, and "다시 보내기" sent it to the AI again.
function delivered(item) {
  return item.state === 'failed' && item.tried && (shownInChat(item) || (view?.waiting || []).some(row => same(row.text, item.text)));
}
async function flush() {
  const item = queue.find(entry => entry.state === 'queued');
  if (!item || flushing || !view || view.off) return;
  if (!item.target.provider_pid) {
    if (!view.providerPid || !view.creationId || item.target.surface_id !== current?.id) return;
    Object.assign(item.target, { creation_id: view.creationId, provider_pid: view.providerPid, provider: view.provider || item.target.provider });
    item.reason = '';
  }
  if (view.creationId !== item.target.creation_id || view.providerPid !== item.target.provider_pid) {
    Object.assign(item, { state: 'failed', error: t('AI 세션이 바뀌어서 보내지 않았어요.') }); draw(); return;
  }
  if (queue.some(entry => entry.state === 'sending')) return;
  flushing = true; Object.assign(item, { state: 'sending', tried: true }); draw();
  try {
    const result = await api('/api/chat/send', { id: item.id, text: item.text, interrupt: item.interrupt === true, ...item.target });
    if (result?.deferred) Object.assign(item, { state: 'queued', reason: result.reason });
    else if (result?.ok) Object.assign(item, { state: 'sent', sentAt: Date.now(), divider: lastDivider(view?.messages), job: { midTurn: result.job?.midTurn === true, interrupted: result.job?.interrupted === true } });
    else Object.assign(item, { state: 'failed', error: result?.job?.error || '' });
  } catch (error) {
    // No answer came back: whether it went in is unknown (see the retry below).
    Object.assign(item, { state: 'failed', error: String(error.message || error), unsure: true });
  } finally {
    flushing = false; draw();
  }
}
// A short line above the composer for an error that has no message bubble.
function alertLine(text) { flash = { text, until: Date.now() + 5000 }; setOff(Boolean(view?.off)); setTimeout(() => setOff(Boolean(view?.off)), 5100); }

function copy(text) {
  // http pages have no clipboard API; a selected textarea still copies.
  const area = document.createElement('textarea');
  area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.append(area); area.select();
  try { document.execCommand('copy'); } catch {}
  area.remove();
}

$('#log').addEventListener('scroll', () => {
  const log = $('#log');
  if (!log.clientHeight) return;
  pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  if (log.scrollTop < 160 && view?.history?.older) loadOlder();
}, { passive: true });
// The rows before the earliest one shown, back to the first conversation in the terminal.
let prepend = false;
async function loadOlder() {
  const target = current;
  if (!target || !view?.history?.older || view.history.loading) return;
  view = { ...view, history: { ...view.history, loading: true, error: '' } };
  draw();
  let page = null, failed = false;
  try { page = await api(`/api/chat/older?${new URLSearchParams({ surface_id: target.id, cursor: view.history.older })}`); }
  catch { failed = true; }
  if (current !== target || !view?.history) return;
  const history = failed ? { ...view.history, loading: false, error: 'failed' } : render.history.earlier(view.history, page);
  view = { ...view, history, messages: render.history.messages(history) };
  prepend = !failed;
  draw();
}
// The rows of an opened group come one after the other (30 ms apart, 120 ms in
// all); anything else that opens fades in as one.
function openRows(key) {
  const rail = [...$('#log').querySelectorAll('[data-chat-toggle]')].find(node => node.dataset.chatToggle === key)?.parentElement.querySelector(':scope > .wb-chat-rail');
  if (!rail) { startFade(`open:${key}`); return; }
  const step = Math.min(30, 120 / Math.max(1, rail.children.length - 1));
  [...rail.children].forEach((_, index) => startFade(`step:${key}#${index}`, node => M.enter(node, { from: 'none', delay: index * step })));
}
$('#log').addEventListener('click', event => {
  const link = event.target.closest('a[data-chat-link]');
  if (link) { event.preventDefault(); if (/^https:\/\//u.test(link.href)) window.open(link.href, '_blank', 'noopener'); return; }
  const button = event.target.closest('button');
  if (!button || !current) return;
  if (button.dataset.chatToggle) {
    const key = button.dataset.chatToggle;
    render.toggle(current.id, key); lastHtml = ''; draw();
    // What the person just opened fades in; a later redraw writes it open without motion.
    const open = render.isOpen(current.id, key);
    if (open) openRows(key);
    startFade(`turn:${key}`, mark => M.play(mark, [{ rotate: open ? '-90deg' : '90deg' }, { rotate: '0deg' }], { duration: 'fast' }));
    return;
  }
  if (button.dataset.chatOlder !== undefined) { loadOlder(); return; }
  if (button.dataset.chatCopy !== undefined) {
    const text = render.copies.get(current.id)?.[Number(button.dataset.chatCopy)];
    if (typeof text === 'string') { copy(text); button.dataset.copied = 'true'; M?.enter(button.firstElementChild, { from: 'none' }); setTimeout(() => delete button.dataset.copied, 1200); }
    return;
  }
  if (button.dataset.retry) {
    const item = queue.find(entry => entry.id === button.dataset.retry);
    if (item && delivered(item)) { queue = queue.filter(entry => entry !== item); draw(); return; }
    if (item && view && !view.off) {
      // When no answer came back, the same id asks again: the computer answers
      // with the delivery it already made instead of typing the message twice.
      const again = item.unsure && view.creationId === item.target.creation_id && view.providerPid === item.target.provider_pid;
      Object.assign(item, { id: again ? item.id : uuid(), unsure: false, state: 'queued', reason: '', error: '',
        target: { ...item.target, creation_id: view.creationId, provider_pid: view.providerPid, provider: view.provider } });
      draw(); flush();
    }
  }
  if (button.dataset.force) { const item = queue.find(entry => entry.id === button.dataset.force); if (item?.state === 'queued') { item.interrupt = true; draw(); flush(); } }
  // Cancelling a waiting message puts it back in the composer; a failed one is just removed.
  if (button.dataset.discard) {
    const item = queue.find(entry => entry.id === button.dataset.discard);
    queue = queue.filter(entry => entry.id !== button.dataset.discard);
    leave(button.closest('.wb-chat-msg'));
    if (item?.state === 'queued' && item.text) {
      const input = $('#text');
      input.value = input.value.trim() ? `${item.text}\n\n${input.value}` : item.text;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    draw();
  }
});
$('#question').addEventListener('click', async event => {
  const option = event.target.closest('button[data-held-q]'), held = view?.held;
  if (option && held && current) {
    const question = held.questions[Number(option.dataset.heldQ)];
    if (!question) return;
    const picks = heldPicks.get(held.key) || {}, chosen = picks[question.question] || new Set(), label = option.dataset.heldLabel;
    if (question.multiSelect) { if (chosen.has(label)) chosen.delete(label); else chosen.add(label); }
    else { chosen.clear(); chosen.add(label); }
    picks[question.question] = chosen; heldPicks.set(held.key, picks);
    if (held.questions.length === 1 && !question.multiSelect) { option.disabled = true; await answerHeld(held); return; }
    const box = $('#question .held'), redraw = () => drawHeld(box, held);
    if (M?.travel && !question.multiSelect) M.travel(box, { selected: `[data-held-q="${option.dataset.heldQ}"][aria-pressed="true"]`, scope: `${held.key}:${option.dataset.heldQ}` }, redraw);
    else redraw();
    return;
  }
  if (event.target.closest('button[data-held-send]') && held && current) { event.target.closest('button').disabled = true; await answerHeld(held); return; }
  const pick = event.target.closest('button[data-choice]');
  if (pick && current && view?.prompt) {
    const row = pick.parentElement;
    if (row.dataset.busy) return;
    row.dataset.busy = '1'; pick.disabled = true;
    try {
      const result = await api('/api/chat/respond', { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId, provider_pid: view.providerPid, provider: view.provider,
        fingerprint: view.prompt.fingerprint, choice_id: pick.dataset.choice });
      if (result?.requiresText) { alertLine(t('아래 입력창에 답을 써서 보내세요.')); $('#text').focus(); }
      setTimeout(poll, 600);
    } catch (error) { alertLine(`${t('답을 보내지 못했어요')}: ${error.message}`); }
    finally { delete row.dataset.busy; pick.disabled = false; }
    return;
  }
  const button = event.target.closest('button[data-key]');
  if (!button || !current) return;
  button.disabled = true;
  try { await api('/api/key', { surface_id: current.id, key: button.dataset.key }); setTimeout(poll, 300); }
  catch (error) { alertLine(`${t('키를 보내지 못했어요')}: ${error.message}`); }
  finally { button.disabled = false; }
});
function closeStopConfirm() {
  const box = $('#stopConfirm');
  if (box.hidden) return;
  leave(box);
  box.hidden = true;
}
$('#stop').textContent = t('멈추기');
$('#model').addEventListener('click', pickModel);
$('#stop').addEventListener('click', () => { reveal($('#stopConfirm'), true); });
$('#stopConfirm span').textContent = t('지금 작업을 멈출까요?');
$('#stopConfirm [data-stop=yes]').textContent = t('멈추기');
$('#stopConfirm [data-stop=no]').textContent = t('취소');
$('#stopConfirm').addEventListener('click', async event => {
  const button = event.target.closest('button[data-stop]');
  if (!button) return;
  closeStopConfirm();
  if (button.dataset.stop !== 'yes' || !current || !view) return;
  try { await api('/api/chat/stop', { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId, provider_pid: view.providerPid, provider: view.provider }); setTimeout(poll, 300); }
  catch (error) { alertLine(`${t('멈추지 못했어요')}: ${error.message}`); }
});

function drawTrash() {
  const rows = trashItems.map(item => {
    const row = document.createElement('article');
    row.className = 'trash-item';
    const description = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = item.name || item.id;
    const detail = document.createElement('small');
    const date = new Date(item.deletedAt);
    const provider = item.provider === 'claude' ? 'Claude' : item.provider === 'codex' ? 'Codex' : '';
    detail.textContent = [item.project, provider, Number.isFinite(date.valueOf()) ? date.toLocaleString(LANG) : ''].filter(Boolean).join(' · ');
    description.append(name, detail);
    const actions = document.createElement('div');
    actions.className = 'trash-actions';
    for (const [action, label] of [['restore', '복원'], ['purge', '영구 삭제']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = action === 'purge' ? 'trash-button trash-danger' : 'trash-button';
      button.textContent = t(label);
      button.setAttribute('aria-label', `${name.textContent} · ${button.textContent}`);
      button.disabled = trashBusy || (action === 'restore' && !item.restorable);
      button.addEventListener('click', () => {
        const identity = { surface_id: item.id, creation_id: item.creationId, deleted_at: item.deletedAt };
        if (action === 'purge') confirmTrash(action, identity);
        else actOnTrash(action, identity);
      });
      actions.append(button);
    }
    row.append(description, actions);
    return row;
  });
  $('#trashItems').replaceChildren(...rows);
}

async function loadTrash() {
  const read = ++trashRead;
  try {
    const result = await api('/api/trash');
    if (read !== trashRead || $('#phoneTrash').hidden) return;
    trashItems = Array.isArray(result.items) ? result.items : [];
    drawTrash();
    if (!trashItems.length && $('#trashNotice').hidden) say($('#trashNotice'), t('휴지통이 비어 있어요.'));
  } catch {
    if (read === trashRead && !$('#phoneTrash').hidden) say($('#trashNotice'), t('휴지통을 불러오지 못했어요.'));
  }
}

function openTrash({ replace = false, message = '' } = {}) {
  closeChat();
  clearInterval(listTimer); clearInterval(computersTimer);
  $('#list').hidden = true;
  $('#chat').hidden = true;
  $('#phoneTrash').hidden = false;
  trashItems = []; drawTrash();
  say($('#trashNotice'), message);
  $('#trashBack').focus();
  if (location.hash !== '#trash') history[replace ? 'replaceState' : 'pushState'](null, '', '#trash');
  loadTrash();
}

let pendingTrash = null;
function confirmTrash(action, identity, chat = null) {
  if (trashBusy || $('#trashConfirm').open) return;
  pendingTrash = { action, identity, chat };
  const moving = action === 'move';
  $('#trashQuestion').textContent = t(moving ? '이 채팅을 휴지통으로 옮길까요?' : '이 기록을 영구 삭제할까요?');
  $('#trashConsequence').textContent = t(moving ? '실행 중인 세션을 종료하고 컴퓨터의 휴지통에 기록을 보관합니다.' : '삭제한 기록은 복구할 수 없어요.');
  $('#trashAccept').textContent = t(moving ? '휴지통으로 이동' : '영구 삭제');
  $('#trashConfirm').showModal();
}

async function actOnTrash(action, identity, chat = null) {
  if (trashBusy) return;
  trashBusy = true;
  trashRead += 1;
  if (action === 'move') $('#trashMove').disabled = true;
  else { say($('#trashNotice'), ''); drawTrash(); }
  try {
    const result = await api(`/api/trash/${action}`, { ...identity, confirmed: true }, 18_000);
    if (!result.ok) throw new Error('Trash operation was not confirmed');
    if (action === 'move' && current === chat) openTrash({ replace: true, message: t('컴퓨터의 휴지통으로 옮겼어요.') });
    if (action !== 'move' && !$('#phoneTrash').hidden) {
      say($('#trashNotice'), t(action === 'restore' ? '컴퓨터에 보관 기록을 복원했어요.' : '기록을 영구 삭제했어요.'));
      $('#trashRefresh').focus();
    }
  } catch {
    const message = t('처리 결과를 확인하지 못했어요. 목록을 새로고침해 주세요.');
    if (action === 'move' && current === chat) alertLine(message);
    else if (!$('#phoneTrash').hidden) say($('#trashNotice'), message);
  } finally {
    trashBusy = false;
    $('#trashMove').disabled = false;
    if (!$('#phoneTrash').hidden) loadTrash();
  }
}

if ($('#phoneTrash')) {
  $('#trashOpen').textContent = $('#trashTitle').textContent = t('휴지통');
  $('#trashRefresh').textContent = t('새로고침');
  $('#trashCancel').textContent = t('취소');
  $('#trashBack').setAttribute('aria-label', t('뒤로'));
  $('#trashMove').setAttribute('aria-label', t('휴지통으로 이동'));
  $('#trashOpen').addEventListener('click', () => openTrash());
  $('#trashBack').addEventListener('click', () => {
    if (history.length > 1 && location.hash === '#trash') history.back();
    else { showList(); $('#trashOpen').focus(); }
  });
  $('#trashRefresh').addEventListener('click', () => { say($('#trashNotice'), ''); loadTrash(); });
  $('#trashMove').addEventListener('click', () => {
    if (current && view?.creationId) confirmTrash('move', { panel_id: current.panelId, surface_id: current.id, creation_id: view.creationId }, current);
  });
  $('#trashCancel').addEventListener('click', () => $('#trashConfirm').close());
  $('#trashConfirm').addEventListener('close', () => { if (!$('#trashConfirm').open) pendingTrash = null; });
  $('#trashAccept').addEventListener('click', () => {
    const pending = pendingTrash;
    pendingTrash = null;
    $('#trashConfirm').close();
    if (pending) actOnTrash(pending.action, pending.identity, pending.chat);
  });
}

$('#back').addEventListener('click', () => history.length > 1 && location.hash === '#c' ? history.back() : showList());
window.addEventListener('popstate', () => {
  if (location.hash === '#trash' && $('#phoneTrash')) openTrash();
  else if (location.hash !== '#c') {
    const fromTrash = $('#phoneTrash') && !$('#phoneTrash').hidden;
    showList();
    if (fromTrash) $('#trashOpen').focus();
  }
});
$('#send').textContent = t('보내기');
$('#force').textContent = t('멈추고 보내기');
$('#force').addEventListener('click', () => submit({ interrupt: true }));
$('#text').placeholder = t('AI에게 보낼 메시지');
$('#text').setAttribute('aria-label', t('AI에게 보낼 메시지'));
$('#text').addEventListener('input', event => { event.target.style.height = 'auto'; event.target.style.height = `${Math.min(140, event.target.scrollHeight)}px`; });
$('#compose').addEventListener('submit', event => { event.preventDefault(); submit(); });
$('#attach').setAttribute('aria-label', t('파일·사진 첨부'));
$('#attach').title = t('파일·사진 첨부');
$('#attach').addEventListener('click', () => $('#filePick').click());
$('#filePick').addEventListener('change', () => { addFiles([...$('#filePick').files]); $('#filePick').value = ''; });
$('#files').addEventListener('click', event => {
  const button = event.target.closest('button[data-unattach]');
  if (!button || !current) return;
  attachments.set(current.id, (attachments.get(current.id) || []).filter(item => item.key !== button.dataset.unattach));
  drawFiles();
});
// "/" list of the open terminal's AI, read again after 30 s or another AI process.
let commandCache = { key: '', at: 0, promise: null };
function loadCommands() {
  if (!current || !view?.providerPid) return Promise.resolve([]);
  const key = `${current.id}:${view.providerPid}`;
  if (commandCache.key === key && Date.now() - commandCache.at < 30000) return commandCache.promise;
  const query = new URLSearchParams({ surface_id: current.id, provider: view.provider || current.provider || '', provider_pid: String(view.providerPid) });
  const promise = api(`/api/commands?${query}`).then(value => Array.isArray(value.commands) ? value.commands : []).catch(() => []);
  commandCache = { key, at: Date.now(), promise };
  return promise;
}
const menu = render.slashMenu({ input: $('#text'), box: $('#slash'), load: loadCommands });
$('#text').addEventListener('keydown', event => { menu.keydown(event); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (current) poll();
  else if ($('#phoneTrash') && !$('#phoneTrash').hidden) loadTrash();
  else { listVisit += 1; loadList(); }
});

showList();

// --- Installing as an app. Needs https (a secure context) for the service worker.
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installPrompt = null;
function hint(text) { say($('#installHint'), text); }
if (isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
if (!standalone) {
  if (!isSecureContext) hint(t('컴퓨터의 Whitebox 설정 › 원격에서 HTTPS를 켜면 앱으로 설치할 수 있어요.'));
  else if (ios) hint(t('공유 버튼 › 홈 화면에 추가를 누르면 앱처럼 쓸 수 있어요.'));
}
$('#install').textContent = t('앱으로 설치');

// --- Notifications. Push needs the service worker, so https only.
const pushSupported = isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushOn = false, pushBusy = false;
function drawPush() {
  const button = $('#notify');
  const label = t(pushOn ? '알림 켜짐' : '알림 받기'), renamed = !button.hidden && button.textContent !== label;
  reveal(button, pushSupported);
  button.textContent = label;
  if (renamed) fadeIn(button);
  button.classList.toggle('on', pushOn);
  button.setAttribute('aria-pressed', String(pushOn));
  button.disabled = pushBusy;
}
// A subscription made for another key (the computer made a new one) cannot be used.
function sameKey(subscription, key) {
  const own = subscription?.options?.applicationServerKey;
  if (!own) return true;
  return btoa(String.fromCharCode(...new Uint8Array(own))).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '') === key;
}
async function pushState() {
  if (pushSupported) {
    try {
      const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      const { public_key: key, on } = await api('/api/push', { endpoint: subscription?.endpoint || '' });
      pushOn = Boolean(subscription && on && sameKey(subscription, key) && Notification.permission === 'granted');
    } catch {}
  }
  drawPush();
}
$('#notify').addEventListener('click', async () => {
  if (pushBusy) return;
  pushBusy = true; drawPush();
  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (pushOn) {
      await api('/api/push/off', { endpoint: subscription?.endpoint || '' });
      await subscription?.unsubscribe();
      pushOn = false;
      hint(t('알림을 껐어요. 다시 누르면 켜져요.'));
    } else {
      if (await Notification.requestPermission() !== 'granted') { hint(t('휴대폰 설정에서 이 앱의 알림을 허용해 주세요.')); return; }
      const { public_key: key } = await api('/api/push', { endpoint: '' });
      if (subscription && !sameKey(subscription, key)) { await subscription.unsubscribe(); subscription = null; }
      // The browser registers with its push service first; that can hang when
      // the service cannot be reached, so the button does not stay stuck.
      subscription = subscription || await Promise.race([
        registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
        new Promise((_, reject) => setTimeout(() => reject(new Error(t('푸시 서버가 답하지 않아요. 잠시 뒤 다시 눌러 보세요.'))), 30000)),
      ]);
      await api('/api/push/on', subscription.toJSON());
      pushOn = true;
      hint('');
    }
  } catch (error) { hint(`${t('알림을 켜지 못했어요')}: ${error.message}`); }
  finally { pushBusy = false; drawPush(); }
});
// The app was already open when a notification was tapped.
if (pushSupported) navigator.serviceWorker.addEventListener('message', event => {
  if (event.data?.type !== 'open' || !event.data.surfaceId) return;
  opening = event.data.surfaceId;
  if (current?.id === opening) { opening = ''; return; }
  showList();
});
pushState();
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; reveal($('#install'), true); });
window.addEventListener('appinstalled', () => { installPrompt = null; $('#install').hidden = true; hint(''); });
$('#install').addEventListener('click', async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  $('#install').hidden = true;
  try { await prompt.prompt(); } catch {}
});
