'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Slash commands the chat composer can offer for a provider. Built-in
// commands are a static list; custom commands, skills and plugin skills are
// read from the same files the CLI reads. Only names and descriptions leave
// this module: command bodies are never exposed.
// The commands each CLI itself offers in its "/" menu (Claude Code's commands
// and bundled skills from code.claude.com/docs/en/commands, Codex 0.160.1's
// SlashCommand list), without removed, hidden or debug-only ones. They are
// built into the program, so no file lists them: update this list with the CLI.
const BUILTIN = {
  claude: [
    ['access', '검증 프로그램 목록'], ['add-dir', '작업 디렉터리 추가'], ['advisor', '조언 모델 켜기·끄기'], ['agents', '에이전트 관리'], ['artifact-capabilities', '아티팩트 기능 참고'],
    ['artifact-diagramming', '아티팩트 다이어그램 안내'], ['artifacts', '아티팩트 목록·첨부'], ['auto-mode-setup', '자동 모드 환경 설정'], ['autocompact', '자동 압축 크기 설정'],
    ['autofix-pr', '클라우드에서 PR 고치기'], ['background', '백그라운드로 넘기기'], ['batch', '여러 곳을 한 번에 바꾸기'], ['big-bets', '큰 기회 찾기 (클라우드)'],
    ['branch', '대화 갈래 만들기'], ['btw', '기록에 안 남는 곁질문'], ['buddy', '가상 펫'], ['bug', '버그 보고'], ['cd', '작업 폴더 옮기기'], ['changelog', '릴리스 노트'],
    ['chrome', 'Chrome 연동 설정'], ['claude-api', 'Claude API 참고'], ['claude-approvals', '승인 정책 편집'], ['claude-in-chrome', '브라우저에서 작업'],
    ['clear', '대화 초기화'], ['code-review', '바뀐 코드 리뷰'], ['color', '입력줄 색'], ['compact', '대화 압축'], ['config', '설정'], ['context', '컨텍스트 사용량'],
    ['copy', '마지막 답 복사'], ['cost', '비용 보기'], ['dataviz', '차트·대시보드 안내'], ['debug', '문제 원인 찾기'], ['deep-research', '웹 조사 보고서'],
    ['design', '화면 시안 만들기'], ['design-sync', '디자인 시스템 올리기'], ['desktop', '데스크톱 앱에서 이어 하기'], ['diff', '바뀐 내용 보기'], ['doctor', '설치 상태 점검'],
    ['effort', '추론 강도'], ['eval-builder', '코드 리뷰 성능 시험'], ['exit', '종료'], ['export', '대화 내보내기'], ['fast', '빠른 모드 전환'], ['feedback', '피드백 보내기'],
    ['fewer-permission-prompts', '권한 질문 줄이기'], ['focus', '집중 보기'], ['fork', '대화를 백그라운드로 복사'], ['goal', '조건을 채울 때까지 계속'], ['help', '도움말'],
    ['hooks', '훅 설정'], ['ide', 'IDE 연동'], ['import', '다른 도구 설정 가져오기'], ['init', 'CLAUDE.md 생성'], ['insights', '최근 세션 보고서'],
    ['install-github-app', 'GitHub 앱 설치'], ['install-slack-app', 'Slack 앱 설치'], ['keybindings', '단축키 파일 열기'], ['list-agents', '대화할 수 있는 에이전트'],
    ['login', '로그인'], ['logout', '로그아웃'], ['loop', '같은 일을 주기적으로 반복'], ['mcp', 'MCP 서버 관리'], ['memory', '메모리 편집'], ['mobile', '모바일 앱 QR'],
    ['model', '모델 선택'], ['motion', '애니메이션 만들기'], ['notifications', '알림 목록'], ['output-style', '출력 스타일'], ['passes', '무료 체험 나누기'],
    ['permissions', '권한 설정'], ['plan', '계획 먼저 쓰기'], ['plugin', '플러그인 관리'], ['plugin-authoring', '모드 만들기 참고'], ['powerup', '기능 배우기'],
    ['privacy-settings', '개인정보 설정'], ['project', 'claude.ai 프로젝트 지정'], ['radio', '라디오'], ['rate-limit-options', '사용 한도 넘기는 방법'],
    ['recap', '세션 한 줄 요약'], ['reload-plugins', '플러그인 다시 읽기'], ['reload-skills', '스킬 다시 읽기'], ['remote-control', '원격 조종 켜기'],
    ['remote-env', '기본 클라우드 환경'], ['rename', '세션 이름 바꾸기'], ['restart', '다시 시작해 업데이트 적용'], ['resume', '이전 대화 이어가기'], ['review', '코드 리뷰'],
    ['rewind', '이전 상태로 되돌리기'], ['run', '앱을 띄워 확인'], ['run-skill-generator', 'run·verify 스킬 만들기'], ['sandbox', '샌드박스 전환'], ['schedule', '예약 작업'],
    ['scroll-speed', '스크롤 속도'], ['security-review', '보안 검토'], ['ship', '커밋·푸시·PR·리뷰'], ['simplify', '바뀐 코드 다듬기'], ['skill-doctor', '스킬 사용량 보기'],
    ['skills', '스킬 목록'], ['slides', '발표 자료 만들기'], ['stats', '사용량 보기'], ['status', '상태 보기'], ['statusline', '상태줄 설정'], ['steward', 'PR 지켜보며 고치기'],
    ['stickers', '스티커'], ['stop', '백그라운드 세션 멈추기'], ['subtask', '백그라운드 하위 작업'], ['tags', '사용 보고 태그'], ['tasks', '백그라운드 작업 보기'],
    ['team-onboarding', '팀 온보딩 안내 만들기'], ['teleport', '클라우드 세션 가져오기'], ['terminal-setup', '터미널 설정'], ['theme', '테마'], ['tui', '터미널 화면 방식'],
    ['ultrareview', '클라우드 심층 코드 리뷰'], ['update-config', '설정 파일 고치기'], ['upgrade', '요금제 올리기'], ['usage', '사용량 보기'], ['usage-credits', '사용 크레딧'],
    ['verify', '실행해서 변경 확인'], ['voice', '음성 입력'], ['web-setup', '클라우드용 GitHub 연결'], ['whiteboard', '화이트보드 만들기'],
    ['workflow-authoring', '워크플로 작성 참고'], ['workflows', '워크플로 진행 보기'],
  ],
  codex: [
    ['model', '모델과 추론 강도 선택'], ['ide', 'IDE 내용 넣기'], ['permissions', '권한 설정'], ['keymap', '단축키 바꾸기'], ['vim', 'Vim 모드 전환'],
    ['setup-default-sandbox', '샌드박스 설정'], ['experimental', '실험 기능'], ['approve', '자동 검토 거부 한 번 허용'], ['memories', '메모리 설정'], ['skills', '스킬'],
    ['import', 'Claude Code 설정 가져오기'], ['hooks', '훅 보기·관리'], ['review', '바뀐 코드 리뷰'], ['rename', '대화 이름 바꾸기'], ['new', '새 대화'], ['archive', '세션 보관'],
    ['delete', '세션 지우기'], ['resume', '이전 대화 이어가기'], ['fork', '대화 갈래 만들기'], ['worktree', '새 워크트리에서 대화'], ['app', '데스크톱 앱에서 이어 하기'],
    ['init', 'AGENTS.md 생성'], ['compact', '대화 압축'], ['recap', '대화 요약'], ['plan', '계획 모드'], ['voice', '음성'], ['goal', '긴 작업의 목표'],
    ['agents', '에이전트 관리'], ['side', '곁대화'], ['btw', '곁대화'], ['copy', '마지막 답 복사'], ['export', '대화 내보내기'], ['raw', '복사하기 쉬운 화면'], ['tui', '화면 방식'],
    ['diff', '변경 사항 보기'], ['mention', '파일 언급'], ['status', '상태 보기'], ['daemon', '백그라운드 서버 관리'], ['warnings', '경고 보기'], ['cd', '작업 폴더 옮기기'],
    ['pwd', '작업 폴더 보기'], ['usage', '사용량 보기'], ['debug-config', '설정 출처 보기'], ['title', '터미널 제목 설정'], ['statusline', '상태줄 설정'], ['theme', '문법 강조 테마'],
    ['pets', '터미널 펫'], ['mcp', 'MCP 도구 보기'], ['apps', '앱 관리'], ['plugins', '플러그인 보기'], ['logout', '로그아웃'], ['quit', '종료'], ['exit', '종료'],
    ['feedback', '피드백 보내기'], ['ps', '백그라운드 터미널 목록'], ['stop', '백그라운드 터미널 멈추기'], ['clear', '화면 지우고 새 대화'], ['subagents', '하위 에이전트 전환'],
  ],
};

const LIMIT = 400;
const NAME = /^[A-Za-z0-9][\w.-]*$/u;

function frontmatterDescription(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(8192);
      const length = fs.readSync(fd, buffer, 0, buffer.length, 0);
      return frontmatterField(buffer.toString('utf8', 0, length), 'description').slice(0, 160);
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}

// One top-level field of a YAML front matter: a plain or quoted value, or a
// block (| or >) whose indented lines follow, joined into one line.
function frontmatterField(head, field) {
  if (!head.startsWith('---')) return '';
  const end = head.indexOf('\n---', 3);
  const lines = (end > 0 ? head.slice(3, end) : head.slice(3)).split(/\r?\n/u);
  const at = lines.findIndex(line => line.startsWith(`${field}:`));
  if (at < 0) return '';
  const value = lines[at].slice(field.length + 1).trim();
  if (!/^[|>][+-]?\d*$/u.test(value)) return value.replace(/^["']|["']$/gu, '').trim();
  const block = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !/^\s/u.test(line)) break;
    block.push(line.trim());
  }
  return block.filter(Boolean).join(' ');
}

// Entries with symlinks followed, as the CLI does (~/.claude/skills/x -> elsewhere).
function safeReaddir(directory) {
  let entries = [];
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap(entry => {
    if (!entry.isSymbolicLink()) return [entry];
    try {
      const stat = fs.statSync(path.join(directory, entry.name));
      return [{ name: entry.name, isDirectory: () => stat.isDirectory(), isFile: () => stat.isFile() }];
    } catch { return []; }
  });
}

// `commands/<name>.md` and `commands/<group>/<name>.md` (namespaced `group:name`).
function commandFiles(directory, prefix = '', depth = 0, output = []) {
  for (const entry of safeReaddir(directory)) {
    if (!NAME.test(entry.name.replace(/\.md$/u, ''))) continue;
    if (entry.isDirectory() && depth < 2) commandFiles(path.join(directory, entry.name), `${prefix}${entry.name}:`, depth + 1, output);
    else if (entry.isFile() && entry.name.endsWith('.md')) output.push({ name: `${prefix}${entry.name.slice(0, -3)}`, file: path.join(directory, entry.name) });
  }
  return output;
}

function skillDirectories(directory) {
  return safeReaddir(directory).filter(entry => entry.isDirectory() && NAME.test(entry.name))
    .map(entry => ({ name: entry.name, file: path.join(directory, entry.name, 'SKILL.md') })).filter(item => fs.existsSync(item.file));
}

// A plugin's own manifest, for its name and component paths.
function pluginManifest(root) {
  try { const value = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8')); return value && typeof value === 'object' ? value : {}; } catch { return {}; }
}

// A manifest path, kept inside the plugin.
function pluginPath(root, value) {
  if (typeof value !== 'string' || !value) return '';
  const full = path.resolve(root, value);
  return full === root || full.startsWith(root + path.sep) ? full : '';
}

const list = value => (Array.isArray(value) ? value : value ? [value] : []);

// Skills of a plugin: skills/ plus every directory the manifest adds (a skill
// folder itself or a folder of skills), or one SKILL.md at the plugin root.
function pluginSkills(root, manifest) {
  const output = [...skillDirectories(path.join(root, 'skills'))];
  for (const entry of list(manifest.skills)) {
    const directory = pluginPath(root, entry);
    if (!directory) continue;
    const file = path.join(directory, 'SKILL.md');
    if (fs.existsSync(file)) output.push({ name: path.basename(directory), file });
    else output.push(...skillDirectories(directory));
  }
  const rootSkill = path.join(root, 'SKILL.md');
  if (!output.length && manifest.skills === undefined && !fs.existsSync(path.join(root, 'skills')) && fs.existsSync(rootSkill)) {
    let name = '';
    try { name = frontmatterField(fs.readFileSync(rootSkill, 'utf8').slice(0, 8192), 'name'); } catch { /* unreadable */ }
    if (NAME.test(name)) output.push({ name, file: rootSkill });
  }
  return output.filter(item => NAME.test(item.name));
}

// Commands of a plugin: commands/, or what the manifest names instead (a file,
// a folder, a list of them, or a map of name -> { source | content, description }).
function pluginCommands(root, manifest) {
  const value = manifest.commands;
  if (value === undefined) return commandFiles(path.join(root, 'commands'));
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).filter(([name]) => NAME.test(name)).map(([name, spec]) => {
      const file = pluginPath(root, spec?.source);
      return { name, file, description: typeof spec?.description === 'string' ? spec.description.slice(0, 160) : '' };
    });
  }
  return list(value).flatMap(entry => {
    const target = pluginPath(root, entry);
    if (!target) return [];
    try {
      if (fs.statSync(target).isDirectory()) return commandFiles(target);
    } catch { return []; }
    const name = path.basename(target).replace(/\.md$/u, '');
    return target.endsWith('.md') && NAME.test(name) ? [{ name, file: target }] : [];
  });
}

// Installed plugins, minus those settings.json turns off (enabledPlugins).
function claudePlugins(claudeDir) {
  const file = path.join(claudeDir, 'plugins', 'installed_plugins.json');
  let enabled = null;
  try { const value = JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8')).enabledPlugins; if (value && typeof value === 'object') enabled = value; } catch { /* no settings: every installed plugin */ }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Object.entries(data.plugins || {}).filter(([key]) => !enabled || enabled[key] === true).flatMap(([key, installs]) => {
      const plugin = String(key).split('@')[0];
      const install = (Array.isArray(installs) ? installs : [installs]).find(item => item && typeof item.installPath === 'string');
      if (!plugin || !NAME.test(plugin) || !install) return [];
      const root = path.resolve(install.installPath);
      const manifest = pluginManifest(root);
      // The CLI names a plugin's commands after its manifest name (Notion:find).
      const name = typeof manifest.name === 'string' && NAME.test(manifest.name) ? manifest.name : plugin;
      return [{ plugin: name, root, manifest }];
    });
  } catch { return []; }
}

// `insert` is what the composer types: Claude runs commands and skills as
// /name; Codex runs custom prompts as /prompts:name and skills as $name.
function listSlashCommands({ provider, cwd = '', home = os.homedir(), claudeDir = path.join(home, '.claude') } = {}) {
  const builtin = BUILTIN[provider];
  if (!builtin) return [];
  const commands = new Map();
  const add = (name, description, source, insert = `/${name}`) => {
    if (!name || commands.has(insert) || commands.size >= LIMIT) return;
    commands.set(insert, { name, description: String(description || ''), source, insert });
  };
  for (const [name, description] of builtin) add(name, description, 'builtin');
  const roots = [];
  if (provider === 'claude') {
    for (const [root, source] of [[claudeDir, 'user'], ...(cwd ? [[path.join(cwd, '.claude'), 'project']] : [])]) {
      roots.push({ commands: path.join(root, 'commands'), skills: path.join(root, 'skills'), prefix: '', source });
    }
    for (const { plugin, root, manifest } of claudePlugins(claudeDir)) {
      roots.push({ commandList: pluginCommands(root, manifest), skillList: pluginSkills(root, manifest), prefix: `${plugin}:`, source: 'plugin' });
    }
  } else if (provider === 'codex') {
    const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
    for (const item of commandFiles(path.join(codexHome, 'prompts'))) add(item.name, frontmatterDescription(item.file), 'user', `/prompts:${item.name}`);
    for (const directory of [path.join(codexHome, 'skills'), ...(cwd ? [path.join(cwd, '.codex', 'skills'), path.join(cwd, '.agents', 'skills')] : []), path.join(home, '.agents', 'skills')]) {
      for (const item of skillDirectories(directory)) add(item.name, frontmatterDescription(item.file), 'skill', `$${item.name}`);
    }
  }
  for (const root of roots) {
    for (const item of root.commandList || commandFiles(root.commands)) add(`${root.prefix}${item.name}`, item.description || (item.file ? frontmatterDescription(item.file) : ''), root.source);
    for (const item of root.skillList || skillDirectories(root.skills)) add(`${root.prefix}${item.name}`, frontmatterDescription(item.file), root.source === 'plugin' ? 'plugin' : 'skill');
  }
  return [...commands.values()].sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { listSlashCommands, BUILTIN };
