'use strict';

const { hasEarlierModels } = require('./claudeEarlierModels');
const crypto = require('crypto');
const {
  injectComprehensionContract,
  normalizedComprehensionContractPromptFingerprints,
  promoteComprehensionCandidate,
} = require('./comprehensionPacket');
const { execFileSync } = require('child_process');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const asyncScans = new Map();
const { blankUsage } = require('./providerRegistry');

const DEFAULT_SCAN_TTL_MS = 12_000;
const WINDOWS_PROCESS_SCRIPT = [
  "$ProgressPreference = 'SilentlyContinue'",
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  "$names = @('claude.exe','codex.exe','node.exe','gemini.exe','grok.exe')",
  '$all = @(Get-CimInstance Win32_Process)',
  '$byPid = @{}',
  'foreach ($process in $all) { $byPid[[int]$process.ProcessId] = $process }',
  '$included = @{}',
  'foreach ($candidate in @($all | Where-Object { $names -contains $_.Name })) {',
  '  $current = $candidate',
  '  for ($depth = 0; $current -and $depth -lt 64; $depth += 1) {',
  '    $currentPid = [int]$current.ProcessId',
  '    if ($currentPid -le 0 -or $included.ContainsKey($currentPid)) { break }',
  '    $included[$currentPid] = $current',
  '    $parentPid = [int]$current.ParentProcessId',
  '    $current = if ($parentPid -gt 0 -and $byPid.ContainsKey($parentPid)) { $byPid[$parentPid] } else { $null }',
  '  }',
  '}',
  '$rows = @($included.Values) | ForEach-Object {',
  "  $started = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { $null }",
  '  [pscustomobject]@{ pid = [int]$_.ProcessId; parentPid = [int]$_.ParentProcessId; name = [string]$_.Name; commandLine = [string]$_.CommandLine; startedAt = $started }',
  '}',
  '@($rows) | ConvertTo-Json -Compress',
].join('; ');
const WINDOWS_PROCESS_SCRIPT_BASE64 = Buffer.from(WINDOWS_PROCESS_SCRIPT, 'utf16le').toString('base64');

function parseCsvRows(value) {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value || '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      field = '';
      if (row.some(item => item.trim())) rows.push(row);
      row = [];
    } else field += char;
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/, ''));
    if (row.some(item => item.trim())) rows.push(row);
  }
  if (!rows.length) return [];
  const headerIndex = rows.findIndex(item => item.some(fieldName => fieldName.replace(/^\uFEFF/, '').trim() === 'ProcessId'));
  if (headerIndex < 0) return [];
  const headers = rows[headerIndex].map(item => item.replace(/^\uFEFF/, '').trim());
  return rows.slice(headerIndex + 1).filter(item => item.length >= headers.length).map(values => Object.fromEntries(headers.map((key, index) => [key, values[index] || ''])));
}

function wmiDateToIso(value) {
  const match = String(value || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{3})\d*([+-])(\d{3})$/);
  if (!match) return null;
  const offsetMinutes = Number(match[9] || 0);
  const offsetHour = String(Math.floor(offsetMinutes / 60)).padStart(2, '0');
  const offsetMinute = String(offsetMinutes % 60).padStart(2, '0');
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.${match[7]}${match[8]}${offsetHour}:${offsetMinute}`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function providerFromWindowsProcess(processInfo = {}) {
  const name = String(processInfo.name || processInfo.Name || '').toLowerCase();
  const commandLine = String(processInfo.commandLine || processInfo.CommandLine || '');
  const args = commandLine.toLowerCase().replace(/\\/g, '/');
  if (name === 'claude.exe') {
    if (args.includes('/windowsapps/claude_') || args.includes('--type=')) return null;
    if (/\bdaemon\s+run\b/i.test(args)) return null;
    if (/^(?:"?[a-z]:)?[^\r\n]*\/\.local\/bin\/claude\.exe"?(?:\s|$)/i.test(args)
      || /^claude(?:\.exe)?(?:\s|$)/i.test(args)) return 'claude';
    return null;
  }
  if (name === 'codex.exe') {
    if (args.includes('/windowsapps/openai.codex_') || /\bapp-server\b/.test(args)) return null;
    return 'codex';
  }
  if (name === 'gemini.exe') return args.includes('--type=') ? null : 'gemini';
  if (name === 'grok.exe') return args.includes('--type=') ? null : 'grok';
  if (name !== 'node.exe') return null;
  if (/@openai[\\/]codex|@openai\/codex/.test(args)) return 'codex';
  if (/@anthropic-ai[\\/]claude-code|@anthropic-ai\/claude-code/.test(args)) return 'claude';
  if (/@google[\\/]gemini-cli|@google\/gemini-cli/.test(args)) return 'gemini';
  if (/node_modules[\\/]grok(?:-cli)?/.test(args)) return 'grok';
  return null;
}

function providerFromPosixProcess(processInfo = {}) {
  const rawName = String(processInfo.name || processInfo.command || '').toLowerCase();
  const args = String(processInfo.commandLine || processInfo.args || '').toLowerCase();
  // macOS ps can truncate the comm column even with -ww. Recover only the
  // executable token whose path agrees with that column, never a later arg.
  const executable = args.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/u);
  const executablePath = executable?.[1] || executable?.[2] || executable?.[3] || '';
  const name = (rawName.startsWith('/') && executablePath.startsWith(rawName)
    ? executablePath : rawName).split('/').pop();
  if (name === 'claude') return /--type=|\/applications\/claude\.app|\bdaemon\s+run\b/.test(args) ? null : 'claude';
  // Older npm builds named the binary codex-<target triple>. Other codex-*
  // executables (codex-code-mode-host, sandboxes) are helpers the CLI starts;
  // taking one for the CLI hides the real process and its conversation log.
  if (name === 'codex' || /^codex-(?:x86_64|aarch64|arm64|x64)-/.test(name)) return /\bapp-server\b|\/applications\/(?:chatgpt|codex)\.app/.test(args) ? null : 'codex';
  if (name === 'gemini') return 'gemini';
  if (name === 'grok') return 'grok';
  if (name !== 'node') return null;
  if (/@openai\/codex/.test(args)) return 'codex';
  if (/@anthropic-ai\/claude-code/.test(args)) return 'claude';
  if (/@google\/gemini-cli/.test(args)) return 'gemini';
  if (/node_modules\/grok(?:-cli)?/.test(args)) return 'grok';
  return null;
}

function elapsedSeconds(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!match) {
    const seconds = Number(text);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }
  return Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600 + Number(match[3] || 0) * 60 + Number(match[4] || 0);
}

function posixProcessRows(value, now = Date.now()) {
  return String(value || '').split(/\r?\n/).map(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/);
    if (!match) return null;
    const age = elapsedSeconds(match[3]);
    if (age == null) return null;
    return {
      pid: Number(match[1]),
      parentPid: Number(match[2]),
      name: match[4],
      commandLine: match[5] || match[4],
      startedAt: new Date(now - age * 1000).toISOString(),
    };
  }).filter(Boolean);
}

function processRows(value) {
  return parseCsvRows(value).map(row => ({
    pid: Number(row.ProcessId || 0),
    parentPid: Number(row.ParentProcessId || 0),
    name: row.Name || '',
    commandLine: row.CommandLine || '',
    startedAt: wmiDateToIso(row.CreationDate),
  })).filter(item => item.pid > 0);
}

function powershellProcessRows(value) {
  const text = (Buffer.isBuffer(value) ? value.toString('utf8') : String(value || '')).replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return (Array.isArray(parsed) ? parsed : [parsed]).map(row => {
    const timestamp = Date.parse(row.startedAt || '');
    return {
      pid: Number(row.pid || 0),
      parentPid: Number(row.parentPid || 0),
      name: String(row.name || ''),
      commandLine: String(row.commandLine || ''),
      startedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
    };
  }).filter(item => item.pid > 0);
}

function windowsProcessRows(run = execFileSync) {
  try {
    const output = run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', WINDOWS_PROCESS_SCRIPT_BASE64], {
      encoding: 'utf8', windowsHide: true, timeout: 8_000, maxBuffer: 4 * 1024 * 1024,
    });
    return powershellProcessRows(output);
  } catch (powershellError) {
    try {
      // WMIC cannot recursively select ancestors in one query. Read the full
      // process table and let selectAgentProcesses retain only provider leaves
      // after it has recorded their bounded parent chain.
      const output = run('wmic.exe', ['process', 'get', 'ProcessId,ParentProcessId,CreationDate,Name,CommandLine', '/format:csv'], {
        encoding: 'utf8', windowsHide: true, timeout: 8_000, maxBuffer: 8 * 1024 * 1024,
      });
      return processRows(output);
    } catch (wmicError) {
      const error = new Error(`Windows에서 실행 중인 프로그램을 확인하지 못했습니다: ${powershellError.message || powershellError}; ${wmicError.message || wmicError}`);
      error.cause = powershellError;
      throw error;
    }
  }
}

function commandLineTokens(value) {
  const text = String(value || '');
  const tokens = [];
  let token = '';
  let tokenStarted = false;
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (character === quote) {
        quote = '';
      } else if (quote === '"' && character === '\\' && text[index + 1] === '"') {
        token += '"';
        index += 1;
      } else token += character;
      tokenStarted = true;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      tokenStarted = true;
    } else if (/\s/u.test(character)) {
      if (tokenStarted) {
        tokens.push(token);
        token = '';
        tokenStarted = false;
      }
    } else {
      token += character;
      tokenStarted = true;
    }
  }
  // A truncated or otherwise malformed process listing must never become
  // writable routing authority.
  if (quote) return [];
  if (tokenStarted) tokens.push(token);
  return tokens;
}

function providerToken(value, provider) {
  const normalized = String(value || '').replace(/\\/gu, '/').toLowerCase();
  const basename = normalized.split('/').pop() || '';
  if (provider === 'claude') {
    return /^claude(?:\.exe)?$/u.test(basename) || normalized.includes('/@anthropic-ai/claude-code/');
  }
  if (provider === 'codex') {
    return /^codex(?:-[a-z0-9_.-]+)?(?:\.exe)?$/u.test(basename) || normalized.includes('/@openai/codex/');
  }
  if (provider === 'gemini') {
    return /^gemini(?:-[a-z0-9_.-]+)?(?:\.exe)?$/u.test(basename) || normalized.includes('/@google/gemini-cli/');
  }
  if (provider === 'grok') {
    return /^grok(?:-[a-z0-9_.-]+)?(?:\.exe)?$/u.test(basename)
      || normalized.includes('/@xai-org/grok/')
      || /\/node_modules\/grok(?:-cli)?\//u.test(normalized);
  }
  return false;
}

function providerInvocationArguments(processInfo, provider) {
  const argv = Array.isArray(processInfo.argv)
    ? processInfo.argv.map(value => String(value))
    : commandLineTokens(processInfo.commandLine || processInfo.CommandLine || processInfo.args || '');
  if (!argv.length) return [];
  // The provider executable must be the process image or the script launched
  // directly by node. Scanning arbitrary later argv would let prompt text
  // containing a package path masquerade as a provider invocation.
  const executable = String(argv[0] || '').replace(/\\/gu, '/').split('/').pop().toLowerCase();
  const invocationIndex = providerToken(argv[0], provider)
    ? 0
    : (/^(?:node|nodejs)(?:\.exe)?$/u.test(executable) && providerToken(argv[1], provider) ? 1 : -1);
  if (invocationIndex < 0) return [];
  return argv.slice(invocationIndex + 1);
}

function canonicalSessionId(value) {
  const id = pathlessSessionId(value);
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(id) ? id : '';
}

function canonicalLeadingOption(args, name) {
  const first = String(args[0] || '');
  if (first === name) return canonicalSessionId(args[1]);
  const prefix = `${name}=`;
  return first.startsWith(prefix) ? canonicalSessionId(first.slice(prefix.length)) : '';
}

function canonicalIdentityOption(args, name) {
  const values = [];
  let found = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = String(args[index] || '');
    if (argument === '--') break;
    const prefix = `${name}=`;
    let candidate = '';
    if (argument === name) {
      found = true;
      candidate = canonicalSessionId(args[index + 1]);
      index += 1;
    } else if (argument.startsWith(prefix)) {
      found = true;
      candidate = canonicalSessionId(argument.slice(prefix.length));
    } else continue;
    // A malformed identity option or two conflicting identities is not an
    // authoritative description of the currently open conversation.
    if (!candidate) return { found: true, value: '' };
    values.push(candidate);
  }
  const unique = [...new Set(values)];
  return { found, value: unique.length === 1 ? unique[0] : '' };
}

function codexArgumentsWithoutLaunchOverrides(args) {
  const filtered = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = String(args[index] || '');
    if (argument === '--') {
      filtered.push(...args.slice(index).map(value => String(value || '')));
      break;
    }
    // Whitebox supplies this exact global override before resume/fork. It is
    // launch policy, not part of the provider conversation identity. Do not
    // strip arbitrary config values or prompt text after a subcommand.
    if (!filtered.length && (argument === '-c' || argument === '--config')
      && args[index + 1] === 'check_for_update_on_startup=false') {
      index += 1;
      continue;
    }
    // The project root is also launch policy. Only consume leading cwd flags
    // so prompt text after resume/fork cannot become a conversation identity.
    if (!filtered.length && (argument === '--cd' || argument === '-C')) {
      if (!String(args[index + 1] || '').trim()) return [];
      index += 1;
      continue;
    }
    if (!filtered.length && (argument.startsWith('--cd=') || argument.startsWith('-C='))) {
      if (!argument.slice(argument.indexOf('=') + 1).trim()) return [];
      continue;
    }
    if (argument === '--remote' || argument === '--remote-auth-token-env') {
      if (!String(args[index + 1] || '').trim()) return [];
      index += 1;
      continue;
    }
    if (argument.startsWith('--remote=') || argument.startsWith('--remote-auth-token-env=')) {
      if (!argument.slice(argument.indexOf('=') + 1).trim()) return [];
      continue;
    }
    filtered.push(argument);
  }
  return filtered;
}

function processSessionExternalId(processInfo = {}, provider = '') {
  const args = providerInvocationArguments(processInfo, provider);
  if (!args.length) return '';
  if (provider === 'claude') {
    // Claude accepts global options in either order. An explicit session id
    // names the resulting conversation (including --fork-session), so it
    // takes precedence over the source named by --resume. Prompt text after
    // `--`, malformed flags, and conflicting duplicates fail closed.
    const sessionId = canonicalIdentityOption(args, '--session-id');
    if (sessionId.found) return sessionId.value;
    return canonicalIdentityOption(args, '--resume').value;
  }
  if (provider === 'codex') {
    const identityArgs = codexArgumentsWithoutLaunchOverrides(args);
    if (identityArgs[0] !== 'resume' || identityArgs[1] === '--last') return '';
    const sessionIndex = identityArgs[1] === '--' ? 2 : 1;
    return canonicalSessionId(identityArgs[sessionIndex]);
  }
  if (provider === 'gemini' || provider === 'grok') {
    return canonicalLeadingOption(args, '--resume');
  }
  return '';
}

function exactCodexForkArguments(processInfo = {}) {
  const args = codexArgumentsWithoutLaunchOverrides(providerInvocationArguments(processInfo, 'codex'));
  if (args.length !== 2 || args[0] !== 'fork') return [];
  const sourceExternalId = canonicalSessionId(args[1]);
  return sourceExternalId && sourceExternalId === args[1]
    ? ['fork', sourceExternalId]
    : [];
}

function processInteractionMode(processInfo = {}, provider = '') {
  const commandLine = String(processInfo.commandLine || processInfo.CommandLine || '');
  if (provider === 'claude' && /(?:^|\s)(?:-p|--print)(?:\s|$)/i.test(commandLine)) return 'batch';
  if (provider === 'codex' && /(?:^|\s)exec(?:\s|$)/i.test(commandLine)) return 'batch';
  if (provider === 'gemini' && /(?:^|\s)(?:-p|--prompt)(?:\s|$)/i.test(commandLine)) return 'batch';
  return 'interactive';
}

function pathlessSessionId(value) {
  const text = String(value || '').trim().replace(/^"|"$/g, '');
  if (!text) return '';
  const basename = text.replace(/\\/g, '/').split('/').pop() || text;
  return basename.replace(/\.jsonl$/i, '');
}

// Claude restarts itself (turning on Code Mode) by running its own program again
// as its direct child with the same arguments, and only waits from then on: the
// child is the AI. One an AI runs as a tool sits under a shell or has its own arguments.
const argumentsOf = row => String(row.commandLine || '').trim().replace(/^(?:"[^"]*"|'[^']*'|\S+)\s*/u, '');
function restartedAs(item, children) {
  if (item.provider !== 'claude') return null;
  return children.find(child => child.provider === 'claude' && Number(child.parentPid) === Number(item.pid)
    && String(child.commandLine || '').trim() && argumentsOf(child) === argumentsOf(item)) || null;
}
// The restarted one runs under the program's own path (".../claude/versions/2.1.357"),
// as Claude's helpers do too, so it counts as Claude only there.
function markRestarted(rows) {
  const byPid = new Map(rows.map(row => [Number(row.pid), row]));
  for (const row of rows) {
    if (row.provider || !/^["']?\S*[\\/]claude[\\/]versions[\\/]\d[\w.-]*["']?(?:\s|$)/u.test(String(row.commandLine || ''))) continue;
    const parent = byPid.get(Number(row.parentPid));
    if (parent?.provider === 'claude' && argumentsOf(parent) === argumentsOf(row)) row.provider = 'claude';
  }
  return rows;
}

function selectAgentProcesses(rows, options = {}) {
  const providerResolver = options.providerResolver || providerFromWindowsProcess;
  const environment = options.environment || 'windows';
  const rawByPid = new Map((rows || [])
    .map(item => [Number(item?.pid), item])
    .filter(([pid]) => Number.isSafeInteger(pid) && pid > 0));
  const annotatedRows = markRestarted(rows.map(item => ({ ...item, provider: providerResolver(item) })));
  const candidates = annotatedRows.filter(item => item.provider && !utilityProcess(item));
  const byParent = new Map();
  for (const item of annotatedRows) {
    if (!byParent.has(item.parentPid)) byParent.set(item.parentPid, []);
    byParent.get(item.parentPid).push(item);
  }
  // A launcher (an npm node script) starts the real CLI of the same kind and
  // mode below it. A native claude or codex binary is the CLI itself, and an
  // interactive AI that runs a one-shot `claude -p` or `codex exec` as a tool
  // is no launcher either: it stays the AI of its terminal.
  const hasProviderDescendant = item => {
    if (restartedAs(item, byParent.get(item.pid) || [])) return true;
    if (executableName(item) !== 'node') return false;
    const mode = processInteractionMode(item, item.provider);
    const queue = [item.pid];
    const seen = new Set(queue);
    while (queue.length) {
      const pid = queue.shift();
      for (const child of byParent.get(pid) || []) {
        if (seen.has(child.pid)) continue;
        if (child.provider === item.provider && !utilityProcess(child)
          && !(mode === 'interactive' && processInteractionMode(child, child.provider) === 'batch')) return true;
        seen.add(child.pid);
        queue.push(child.pid);
      }
    }
    return false;
  };
  const ancestorPids = item => {
    const result = [];
    const seen = new Set([Number(item.pid)]);
    let parentPid = Number(item.parentPid);
    for (let depth = 0; depth < 64; depth += 1) {
      if (!Number.isSafeInteger(parentPid) || parentPid <= 0 || seen.has(parentPid)) break;
      result.push(parentPid);
      seen.add(parentPid);
      const parent = rawByPid.get(parentPid);
      if (!parent) break;
      parentPid = Number(parent.parentPid);
    }
    return result;
  };
  return candidates.filter(item => !hasProviderDescendant(item)).map(item => ({
    id: `${environment}:${item.provider}:${item.pid}`,
    environment,
    provider: item.provider,
    pid: item.pid,
    parentPid: item.parentPid,
    ancestorPids: ancestorPids(item),
    ...(environment === 'macos' && ancestorPids(item).some(pid => /\/cmux[^/]*\.app\/Contents\/MacOS\/cmux$/i.test(String(rawByPid.get(pid)?.name || '')))
      ? { terminalHost: 'cmux' } : {}),
    command: String(item.name || '').replace(/\.exe$/i, '').split(/[\\/]/).pop(),
    startedAt: item.startedAt,
    externalId: processSessionExternalId(item, item.provider),
    interactionMode: processInteractionMode(item, item.provider),
    forkArguments: item.provider === 'codex' ? exactCodexForkArguments(item) : [],
    ...(item.provider === 'claude' && hasEarlierModels(item.commandLine) ? { earlierModels: true } : {}),
  })).sort((a, b) => a.provider.localeCompare(b.provider) || a.pid - b.pid);
}

// The executable's file name, lower case and without .exe. macOS ps can cut the
// name column short; the command line's first token is used when it agrees.
function executableName(processInfo = {}) {
  const raw = String(processInfo.name || processInfo.Name || '').toLowerCase().replace(/\\/g, '/');
  const args = String(processInfo.commandLine || processInfo.CommandLine || processInfo.args || '').toLowerCase().replace(/\\/g, '/');
  const first = args.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/u);
  const executable = first?.[1] || first?.[2] || first?.[3] || '';
  return (raw.startsWith('/') && executable.startsWith(raw) ? executable : raw).split('/').pop().replace(/\.exe$/u, '');
}

function utilityProcess(processInfo = {}) {
  const commandLine = String(processInfo.commandLine || processInfo.args || '');
  // Non-persistent questionnaire workers have no user conversation to attach.
  // Exclude before runtime matching so they cannot revive an unrelated card.
  if ((commandLine.includes('Whitebox internal comprehension questionnaire.') || commandLine.includes('Whitebox internal terminal review.'))
    && /--(?:ephemeral|no-session-persistence)\b/u.test(commandLine)) return true;
  return /(?:^|\s)(?:-p|--print)\s+["']?(?:Extract durable memory candidates from this Claude Code transcript tail|Reply with exactly OK\. Do not use tools\.?|You are a memory extraction)/i.test(commandLine);
}

function utilitySession(session) {
  return Boolean(session && session.utilityKind)
    || /^(?:extract durable memory candidates|approved command prefix saved|you are a memory extraction|reply with exactly ok\. do not use tools)/i.test(String(session && session.title || '').trim());
}

function runtimeLinkScore(session, processInfo, now = Date.now()) {
  if (!session || session.provider !== processInfo.provider) return -Infinity;
  if (!session.environment || session.environment.kind !== processInfo.environment) return -Infinity;
  if (utilitySession(session)) return -Infinity;
  if (/^(?:claude-desktop|codex-desktop|codex-ide)$/i.test(String(session.clientKind || ''))) return -Infinity;
  let score = session.parentId ? -800 : 2_000;
  if (session.status === 'running' || session.status === 'starting') score += 3_000;
  else if (session.status === 'waiting') score += 1_000;
  const ageMinutes = Math.max(0, (now - Date.parse(session.updatedAt || 0)) / 60_000);
  score += Math.max(0, 2_880 - ageMinutes);
  const sessionStart = Date.parse(session.startedAt || 0);
  const processStart = Date.parse(processInfo.startedAt || 0);
  if (!Number.isFinite(sessionStart) || !Number.isFinite(processStart)) return -Infinity;
  const deltaMinutes = Math.abs(sessionStart - processStart) / 60_000;
  if (deltaMinutes > 5) return -Infinity;
  score += 6_000 - deltaMinutes * 200;
  return score;
}

function markRuntime(session, presence) {
  const existing = Array.isArray(session.runtimePresence) ? session.runtimePresence : [];
  if (!existing.some(item => item.id === presence.id)) existing.push(presence);
  session.runtimePresence = existing;
  const finalAt = Date.parse(session.completedAt || session.endedAt || 0);
  const runtimeStartedAt = Date.parse(presence.startedAt || 0);
  const finalState = ['completed', 'failed', 'cancelled'].includes(String(session.status || ''))
    || Boolean(session.completionObserved && session.completedAt);
  const finalStatusObserved = finalState && (
    !Number.isFinite(runtimeStartedAt)
    || !Number.isFinite(finalAt)
    || finalAt >= runtimeStartedAt
  );
  if (presence.interactionMode === 'batch' && !finalStatusObserved) {
    session.conversationStatus = session.status;
    session.status = 'running';
    session.activityState = 'working';
    session.statusDetail = '화면 밖에서 AI가 계속 작업 중';
    session.statusObserved = true;
  }
  return session;
}

function syntheticRuntimeSession(processInfo, now = Date.now()) {
  const label = processInfo.provider === 'claude' ? 'Claude' : (processInfo.provider === 'codex' ? 'GPT · Codex' : (processInfo.provider === 'gemini' ? 'Gemini' : 'Grok'));
  const environmentLabel = processInfo.environment === 'macos' ? 'macOS' : (processInfo.environment === 'linux' ? 'Linux' : 'Windows');
  const updatedAt = new Date(now).toISOString();
  return {
    id: `runtime:${processInfo.id}`,
    externalId: `process-${processInfo.pid}`,
    provider: processInfo.provider,
    parentId: null,
    depth: 0,
    agentName: '',
    agentRole: '',
    environment: { kind: processInfo.environment || 'windows', distro: '', label: `${environmentLabel}에서 실행 중인 프로그램`, home: '' },
    title: `${label} AI 프로그램 · 번호 ${processInfo.pid}`,
    model: '',
    cwd: '',
    branch: '',
    workspace: '작업 폴더 확인 중',
    source: 'runtime-process',
    sourceLabel: `${environmentLabel}에서 실행 중인 프로그램`,
    clientKind: 'external-cli',
    status: 'running',
    activityState: 'working',
    statusDetail: 'AI 프로그램 실행 중',
    statusObserved: true,
    startedAt: processInfo.startedAt || updatedAt,
    updatedAt,
    endedAt: null,
    truncated: false,
    runId: null,
    usage: blankUsage(),
    turnUsage: blankUsage(),
    context: { used: 0, window: 0, percent: 0, source: 'unknown' },
    childIds: [],
    runtimePresence: [{ ...processInfo, kind: processInfo.environment || 'windows', label: `${environmentLabel} AI 프로그램` }],
    messages: [{ id: `runtime:${processInfo.pid}:notice`, role: 'system', type: 'notice', title: '실행 중인 AI 프로그램 찾음', text: '실행 중인 AI 프로그램은 확인했지만 연결할 대화 기록을 아직 찾지 못했습니다.', status: 'running', timestamp: updatedAt }],
    lifecycle: [{ id: `runtime:${processInfo.pid}:start`, type: 'session-start', label: '실행 중인 AI 프로그램 찾음', detail: '프로그램 실행 중', status: 'running', timestamp: processInfo.startedAt || updatedAt }],
  };
}

function normalizedPromptText(value, limit = 6_000) {
  const text = String(value == null ? '' : value).replace(/\u0000/g, '').trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function promptFingerprint(value) {
  const text = normalizedPromptText(value);
  return text ? crypto.createHash('sha256').update(text, 'utf8').digest('hex') : '';
}

const BRIDGE_CLOCK_SKEW_MS = 5_000;
const BRIDGE_DISCOVERY_WINDOW_MS = 5 * 60_000;
const FORK_DISCOVERY_WINDOW_MS = 60_000;
const CODEX_FORK_PROOF_AUTHORITY = 'codex-fork-lineage-v1';
const CODEX_FORK_PROCESS_PROOF_AUTHORITY = 'codex-fork-process-v1';

function withinBridgeDiscoveryWindow(value, bridgeStart) {
  const timestamp = Date.parse(value || 0);
  return Number.isFinite(timestamp)
    && timestamp >= bridgeStart - BRIDGE_CLOCK_SKEW_MS
    && timestamp <= bridgeStart + BRIDGE_DISCOVERY_WINDOW_MS;
}

const messagePromptFingerprints = new WeakMap();

function cachedMessagePromptFingerprint(message) {
  if (!message || typeof message !== 'object') return promptFingerprint(message?.text);
  const text = message.text;
  let cached = messagePromptFingerprints.get(message);
  if (!cached || cached.text !== text) {
    cached = { text, fingerprint: promptFingerprint(text) };
    messagePromptFingerprints.set(message, cached);
  }
  return cached.fingerprint;
}

function bridgePromptMatches(session, bridge) {
  const expected = String(bridge?.initialPromptFingerprint || '').trim().toLowerCase();
  const bridgeStart = Date.parse(bridge?.startedAt || 0);
  if (!/^[a-f0-9]{64}$/u.test(expected) || !Number.isFinite(bridgeStart)) return false;
  if (bridge?.initialPromptFingerprintVersion === 'instructions-v1') {
    return bridgeComprehensionLaunchOwned(bridge)
      && normalizedComprehensionContractPromptFingerprints([...(session.comprehensionUserPromptFingerprints || []), ...(session.bridgeLaunchProof?.userFingerprints || [])]).includes(expected);
  }
  if (bridge?.initialPromptFingerprintVersion === 'raw-v1') {
    const exactPromptFingerprints = normalizedComprehensionContractPromptFingerprints(
      [...(session.comprehensionContractPromptFingerprints || []), ...(session.bridgeLaunchProof?.contractFingerprints || [])],
    );
    // raw-v1 bridge provenance is paired only with the exact parser proof.
    // Missing, malformed, or mismatched proof must not fall back to the legacy
    // display-clipped comparison.
    return (session.comprehensionContractObserved === true || session.bridgeLaunchProof?.contractObserved === true)
      && exactPromptFingerprints.length > 0
      && exactPromptFingerprints.includes(expected);
  }
  return [...(session?.bridgeLaunchProof?.messages || []), ...(session?.messages || [])].some(message => {
    if (message?.role !== 'user' || !withinBridgeDiscoveryWindow(message.timestamp, bridgeStart)) return false;
    if (cachedMessagePromptFingerprint(message) === expected) return true;
    if (session.comprehensionContractObserved !== true) return false;
    try {
      return promptFingerprint(injectComprehensionContract(message.text)) === expected;
    } catch (_invalidComprehensionPrompt) {
      return false;
    }
  });
}

function bridgeComprehensionLaunchOwned(bridge) {
  return bridge?.comprehensionContractInjected === true
    && /^[a-f0-9]{64}$/u.test(String(bridge?.initialPromptFingerprint || '').trim().toLowerCase());
}

function bridgeComprehensionBindingOwned(session, bridge) {
  const sessionId = String(session?.id || '').trim();
  const linkedSessionId = String(bridge?.linkedSessionId || '').trim();
  const boundSessionId = String(bridge?.comprehensionBoundSessionId || '').trim();
  const initialPromptFingerprint = String(bridge?.initialPromptFingerprint || '').trim().toLowerCase();
  const bindingPromptFingerprint = String(bridge?.comprehensionPromptFingerprint || '').trim().toLowerCase();
  return bridgeComprehensionLaunchOwned(bridge)
    && bridge?.comprehensionOwnershipVerified === true
    && Boolean(sessionId)
    && linkedSessionId === sessionId
    && boundSessionId === sessionId
    && bindingPromptFingerprint === initialPromptFingerprint;
}

function promoteBridgeComprehension(session, bridge, authority) {
  if (!bridgeComprehensionLaunchOwned(bridge)
    || (bridge.initialPromptFingerprintVersion !== 'instructions-v1' && session?.comprehensionContractObserved !== true)
    || !bridgePromptMatches(session, bridge)) return false;
  return promoteComprehensionCandidate(session, authority);
}

function normalizedConnectionPath(value, caseInsensitive = false) {
  const normalized = String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return caseInsensitive ? normalized.toLowerCase() : normalized;
}

function forkBridgeGuardConfigured(bridge) {
  const sourceSessionId = String(bridge?.agentForkSourceSessionId || '').trim();
  const sourceSignature = String(bridge?.agentForkSourceSignature || '').trim().toLowerCase();
  const creationId = String(bridge?.creationId || '').trim();
  return bridge?.provider === 'codex'
    && bridge?.forkProofAuthority === CODEX_FORK_PROOF_AUTHORITY
    && /^codex:[A-Za-z0-9][A-Za-z0-9._:-]{0,193}$/u.test(sourceSessionId)
    && /^acs1:[a-f0-9]{64}$/u.test(sourceSignature)
    && /^create:[A-Za-z0-9][A-Za-z0-9._:-]{0,193}$/u.test(creationId);
}

function hasForkBridgeMetadata(bridge) {
  return Boolean(bridge?.agentForkSourceSessionId
    || bridge?.agentForkSourceSignature
    || bridge?.forkProofAuthority);
}

function forkBridgeConfigured(bridge) {
  const pid = Number(bridge?.pid);
  return forkBridgeGuardConfigured(bridge)
    && Number.isSafeInteger(pid)
    && pid > 0;
}

function forkBridgeGuardCandidateMatches(session, bridge) {
  if (!forkBridgeGuardConfigured(bridge)) return false;
  const sourceSessionId = String(bridge.agentForkSourceSessionId).trim();
  const sessionId = String(session?.id || '').trim();
  const externalId = String(session?.externalId || '').trim();
  const environment = String(session?.environment?.kind || '').trim().toLowerCase();
  const bridgeEnvironment = String(bridge?.environment || '').trim().toLowerCase();
  const distro = String(session?.environment?.distro || '').trim().toLowerCase();
  const bridgeDistro = String(bridge?.distro || '').trim().toLowerCase();
  const sourceLineage = String(session?.forkSourceSessionId || '').trim() === sourceSessionId
    || String(session?.forkHistoryBaseSessionId || '').trim() === sourceSessionId;
  return session?.provider === 'codex'
    && !session?.parentId
    && sessionId === `codex:${externalId}`
    && sessionId !== sourceSessionId
    && environment === bridgeEnvironment
    && distro === bridgeDistro
    && sourceLineage;
}

function normalizedObservedAncestorPids(value, parentPid = 0) {
  if (value != null && !Array.isArray(value)) return null;
  if (Array.isArray(value) && value.length > 64) return null;
  const observed = [];
  const seen = new Set();
  const values = [parentPid, ...(value || [])];
  for (const rawPid of values) {
    const pid = Number(rawPid);
    if (!pid) continue;
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    if (seen.has(pid)) continue;
    seen.add(pid);
    observed.push(pid);
  }
  return observed;
}

function processForkArguments(processInfo = {}) {
  const declared = processInfo.forkArguments;
  if (declared != null) {
    if (!Array.isArray(declared) || declared.length !== 2) return [];
    const sourceExternalId = canonicalSessionId(declared[1]);
    return declared[0] === 'fork' && sourceExternalId === declared[1]
      ? ['fork', sourceExternalId]
      : [];
  }
  return exactCodexForkArguments(processInfo);
}

function forkBridgeProcessProof(bridge, processSnapshot) {
  if (!forkBridgeConfigured(bridge)
    || processSnapshot?.available !== true
    || !Array.isArray(processSnapshot.processes)) return null;
  const bridgeEnvironment = String(bridge.environment || '').trim().toLowerCase();
  // The local Windows process table exposes wsl.exe but not the Linux provider
  // PID/start/argv chain inside a distro. Until a WSL-native snapshot carries
  // that evidence, accepting a Windows launcher PID would be a cross-kernel
  // identity guess rather than process proof.
  if (bridgeEnvironment === 'wsl') return null;
  const terminalPid = Number(bridge.pid);
  const tied = [];
  for (const processInfo of processSnapshot.processes) {
    if (String(processInfo?.provider || '').trim().toLowerCase() !== 'codex'
      || String(processInfo?.environment || '').trim().toLowerCase() !== bridgeEnvironment) continue;
    const providerPid = Number(processInfo.pid);
    if (!Number.isSafeInteger(providerPid) || providerPid <= 0) continue;
    const ancestorPids = normalizedObservedAncestorPids(processInfo.ancestorPids, processInfo.parentPid);
    if (!ancestorPids) continue;
    if (providerPid === terminalPid || ancestorPids.includes(terminalPid)) {
      tied.push({ processInfo, providerPid, ancestorPids });
    }
  }
  // More than one Codex descendant is not proof of which process produced the
  // transcript, even if one happens to have the expected argv.
  if (tied.length !== 1) return null;
  const [{ processInfo, providerPid, ancestorPids }] = tied;
  const sourceSessionId = String(bridge.agentForkSourceSessionId || '').trim();
  const sourceExternalId = sourceSessionId.startsWith('codex:')
    ? sourceSessionId.slice('codex:'.length)
    : '';
  const forkArguments = processForkArguments(processInfo);
  if (forkArguments.length !== 2 || forkArguments[1] !== sourceExternalId) return null;
  const terminalStartedAt = Date.parse(bridge.startedAt || 0);
  const providerStartedAt = Date.parse(processInfo.startedAt || 0);
  if (!Number.isFinite(terminalStartedAt)
    || !Number.isFinite(providerStartedAt)
    || providerStartedAt < terminalStartedAt - BRIDGE_CLOCK_SKEW_MS
    || providerStartedAt > terminalStartedAt + FORK_DISCOVERY_WINDOW_MS) return null;
  return {
    forkProcessProofAuthority: CODEX_FORK_PROCESS_PROOF_AUTHORITY,
    forkProcessSnapshotAvailable: true,
    forkProcessProvider: 'codex',
    forkProcessPid: providerPid,
    forkProcessAncestorPids: ancestorPids,
    forkProcessArgs: forkArguments,
    forkProcessStartedAt: new Date(providerStartedAt).toISOString(),
    forkProcessCandidateCount: 1,
  };
}

function forkBridgeBindingGuardSessionIds(sessions, bridges) {
  const guarded = new Set();
  for (const bridge of bridges || []) {
    if (!forkBridgeGuardConfigured(bridge)) continue;
    for (const session of sessions || []) {
      if (forkBridgeGuardCandidateMatches(session, bridge)) {
        guarded.add(String(session.id || ''));
      }
    }
  }
  return [...guarded].filter(Boolean);
}

function bridgeLinkScore(session, bridge, now = Date.now()) {
  if (!session || session.provider !== bridge.provider) return -Infinity;
  if (!session.environment || session.environment.kind !== bridge.environment) return -Infinity;
  if (utilitySession(session)) return -Infinity;
  if (session.clientKind === 'codex-desktop' || session.clientKind === 'codex-ide' || session.clientKind === 'claude-desktop') return -Infinity;
  const hasForkSource = hasForkBridgeMetadata(bridge);
  // PID ancestry and exact fork argv prove which provider process belongs to
  // the PTY, but Codex does not currently return the child conversation ID to
  // that process. A simultaneous external fork can therefore produce an
  // indistinguishable transcript. Keep the provisional bridge unresolved and
  // guarded until a provider-owned child ID exists instead of adopting by
  // timing/cwd/process inference.
  if (hasForkSource) return -Infinity;
  // An unbound terminal and a recent history often share provider, cwd, and
  // start time. Those fields alone previously attached a fresh PTY to an older
  // conversation before the provider wrote its new transcript. Require the
  // exact launch prompt observed in that transcript before inferring a link.
  if (bridge.terminalId && !bridgePromptMatches(session, bridge)) return -Infinity;
  let score = session.parentId ? -500 : 3_000;
  const sessionCwd = normalizedConnectionPath(session.cwd, session.environment.kind === 'windows');
  const bridgeCwd = normalizedConnectionPath(bridge.cwd, session.environment.kind === 'windows');
  if (sessionCwd && bridgeCwd && sessionCwd === bridgeCwd) score += 8_000;
  const sessionStart = Date.parse(session.startedAt || 0);
  const bridgeStart = Date.parse(bridge.startedAt || 0);
  if (!Number.isFinite(sessionStart) || !Number.isFinite(bridgeStart)) return -Infinity;
  if (!withinBridgeDiscoveryWindow(session.startedAt, bridgeStart)) return -Infinity;
  const delta = Math.abs(sessionStart - bridgeStart) / 60_000;
  score += delta <= 1 ? 8_000 : 4_000;
  const age = Math.max(0, (now - Date.parse(session.updatedAt || 0)) / 60_000);
  return score + Math.max(0, 720 - age);
}

function syntheticBridgeSession(bridge, now = Date.now()) {
  const session = syntheticRuntimeSession({ ...bridge, id: `bridge:${bridge.id}` }, now);
  session.id = `bridge:${bridge.id}`;
  session.externalId = bridge.id;
  session.title = String(bridge.title || '').trim()
    || `${bridge.provider === 'codex' ? 'GPT · Codex' : bridge.provider} 외부 연결`;
  session.cwd = bridge.cwd || '';
  session.workspace = session.cwd ? session.cwd.replace(/\\/g, '/').split('/').filter(Boolean).pop() : '작업 폴더 확인 중';
  session.source = 'whitebox-bridge';
  session.sourceLabel = 'Whitebox 외부 명령창 연결';
  session.clientKind = 'whitebox-bridge';
  session.runtimePresence = [{ ...bridge, kind: 'bridge', label: 'Whitebox 외부 명령창 연결' }];
  session.statusDetail = '안전하게 연결된 외부 명령창';
  return session;
}

function inferredBridgeBindings(sessions, minimumScore = 15_000) {
  const candidates = [];
  for (const session of sessions || []) {
    const provider = String(session?.provider || '').trim().toLowerCase();
    const sessionId = String(session?.id || '').trim();
    if (!provider || session?.parentId || !sessionId.startsWith(`${provider}:`) || sessionId.length > 100) continue;
    for (const presence of session.runtimePresence || []) {
      const terminalId = String(presence?.terminalId || '').trim();
      const score = Number(presence?.linkScore);
      const forkSourceSessionId = String(presence?.agentForkSourceSessionId || '').trim();
      const forkSourceSignature = String(presence?.agentForkSourceSignature || '').trim().toLowerCase();
      const forkAdoption = Boolean(forkSourceSessionId && forkSourceSignature);
      if (forkAdoption) continue;
      if (presence?.kind !== 'bridge'
        || presence?.provider !== provider
        || !terminalId
        || presence.bindingTerminalCandidateCount !== 1
        || presence.bindingSessionCandidateCount !== 1
        || !Number.isFinite(score)
        || score < minimumScore
        || !String(presence.initialPromptFingerprint || '').trim()) continue;
      candidates.push({
        terminalId,
        sessionId,
        externalId: String(session.externalId || '').trim(),
        provider,
        environment: String(session.environment?.kind || '').trim().toLowerCase(),
        distro: String(session.environment?.distro || '').trim(),
        promptFingerprint: String(presence.initialPromptFingerprint || '').trim().toLowerCase(),
        forkSourceSessionId,
        forkHistoryBaseSessionId: String(session.forkHistoryBaseSessionId || '').trim(),
        forkHistoryEndOrdinalExclusive: session.forkHistoryEndOrdinalExclusive,
        forkHistoryEndByteOffset: session.forkHistoryEndByteOffset,
        forkSourceSignature,
        forkProofAuthority: String(presence.forkProofAuthority || '').trim(),
        forkCreationId: String(presence.creationId || '').trim(),
        forkTerminalPid: Number(presence.pid),
        forkTerminalCreatedAt: String(presence.startedAt || '').trim(),
        forkChildStartedAt: String(session.startedAt || '').trim(),
        forkChildCwd: String(session.originCwd || session.cwd || '').trim(),
        forkClientKind: String(session.clientKind || '').trim(),
        forkBindingTerminalCandidateCount: Number(presence.bindingTerminalCandidateCount),
        forkBindingSessionCandidateCount: Number(presence.bindingSessionCandidateCount),
        linkScore: score,
      });
    }
  }
  const terminalCounts = new Map();
  const sessionCounts = new Map();
  for (const candidate of candidates) {
    terminalCounts.set(candidate.terminalId, (terminalCounts.get(candidate.terminalId) || 0) + 1);
    sessionCounts.set(candidate.sessionId, (sessionCounts.get(candidate.sessionId) || 0) + 1);
  }
  return candidates.filter(candidate => terminalCounts.get(candidate.terminalId) === 1 && sessionCounts.get(candidate.sessionId) === 1);
}

function applyRuntimePresence(agentSessions, tmuxSnapshot, processSnapshot, now = Date.now(), bridges = []) {
  // Runtime linking only changes top-level status fields and runtimePresence.
  // Preserve the large immutable histories instead of deep-cloning every card
  // on each monitor tick.
  const sessions = (agentSessions || []).map(session => ({
    ...session,
    runtimePresence: (session.runtimePresence || []).map(item => ({ ...item })),
  }));
  const byId = new Map(sessions.map(session => [session.id, session]));
  const usedSessionIds = new Set();
  const usedBridgeIds = new Set();
  const bridgePairs = [];
  const explicitlyLinkedSessionIds = new Set();
  for (const bridge of bridges || []) {
    if (bridge?.comprehensionProvenanceOnly === true) {
      // This record exists only to restore packet provenance after the PTY has
      // exited. It must never create a synthetic/live runtime presence or a
      // writable terminal target.
      usedBridgeIds.add(bridge.id);
      const linkedSessionId = String(bridge.linkedSessionId || '').trim();
      const linked = linkedSessionId ? byId.get(linkedSessionId) : null;
      if (linked
        && linked.provider === bridge.provider
        && !utilitySession(linked)
        && bridgeComprehensionBindingOwned(linked, bridge)) {
        promoteComprehensionCandidate(linked, 'whitebox-terminal-binding');
      }
      continue;
    }
    // Only a binding that TerminalManager already authenticated and persisted
    // is authoritative here. A generic bridge id/sessionId is merely a runtime
    // hint and must go through the exact prompt candidate graph below.
    const explicitId = [bridge.linkedSessionId, bridge.bridgeId]
      .map(value => String(value || ''))
      .find(id => id && byId.has(id));
    const linked = explicitId && byId.get(explicitId);
    if (!linked || linked.provider !== bridge.provider || utilitySession(linked)) continue;
    usedBridgeIds.add(bridge.id);
    usedSessionIds.add(linked.id);
    if (bridgeComprehensionBindingOwned(linked, bridge)) {
      promoteComprehensionCandidate(linked, 'whitebox-terminal-binding');
    }
    explicitlyLinkedSessionIds.add(linked.id);
    markRuntime(linked, { ...bridge, kind: 'bridge', label: 'Whitebox AI 명령창', linkScore: 'explicit' });
  }
  for (const bridge of bridges || []) {
    if (usedBridgeIds.has(bridge.id)) continue;
    for (const session of sessions) {
      const score = bridgeLinkScore(session, bridge, now);
      if (score > 0) bridgePairs.push({ bridge, session, score });
    }
  }
  // Preserve ambiguity from the complete candidate graph before the greedy
  // runtime display match consumes either side. A chosen best row is not safe
  // to persist when the same terminal could still represent two histories, or
  // two fresh terminals could both represent the same history.
  const terminalCandidates = new Map();
  const sessionCandidates = new Map();
  for (const pair of bridgePairs) {
    const terminalId = String(pair.bridge.terminalId || pair.bridge.id || '');
    if (!terminalCandidates.has(terminalId)) terminalCandidates.set(terminalId, new Set());
    terminalCandidates.get(terminalId).add(pair.session.id);
    if (!sessionCandidates.has(pair.session.id)) sessionCandidates.set(pair.session.id, new Set());
    sessionCandidates.get(pair.session.id).add(terminalId);
  }
  bridgePairs.sort((a, b) => b.score - a.score);
  for (const pair of bridgePairs) {
    if (usedBridgeIds.has(pair.bridge.id)) continue;
    const terminalId = String(pair.bridge.terminalId || pair.bridge.id || '');
    if (terminalCandidates.get(terminalId)?.size !== 1
      || sessionCandidates.get(pair.session.id)?.size !== 1) {
      continue;
    }
    usedBridgeIds.add(pair.bridge.id);
    // A previously misclassified launch may already have a separately resumed
    // terminal for this exact conversation. Fold its duplicate display only;
    // retain the authenticated resumed terminal as the sole writable target.
    if (explicitlyLinkedSessionIds.has(pair.session.id)) continue;
    usedSessionIds.add(pair.session.id);
    promoteBridgeComprehension(pair.session, pair.bridge, 'whitebox-terminal-bridge');
    markRuntime(pair.session, {
      ...pair.bridge,
      kind: 'bridge',
      label: 'Whitebox 외부 명령창 연결',
      linkScore: Math.round(pair.score),
      bindingTerminalCandidateCount: terminalCandidates.get(terminalId)?.size || 0,
      bindingSessionCandidateCount: sessionCandidates.get(pair.session.id)?.size || 0,
    });
  }
  for (const distro of tmuxSnapshot && tmuxSnapshot.distros || []) {
    if (distro.stale) continue;
    for (const tmuxSession of distro.sessions || []) {
      for (const window of tmuxSession.windows || []) {
        for (const pane of window.panes || []) {
          const agent = pane.agent;
          const linked = agent && agent.linkedSessionId && byId.get(agent.linkedSessionId);
          if (!linked || pane.dead || agent.linkAuthority !== 'explicit-session-id') continue;
          // A Whitebox-managed tmux task has two runtime layers: its owning
          // terminal bridge and the tmux pane that carries the same PTY. The
          // bridge is the user-facing terminal identity, so don't count its
          // exact managed pane as a second related terminal.
          const representedByManagedBridge = (linked.runtimePresence || []).some(presence => (
            presence.kind === 'bridge'
            && presence.backend === 'managed-tmux'
            && String(presence.managedTmuxSession || '') === String(tmuxSession.name || '')
            && (!presence.distro || String(presence.distro) === String(distro.name || ''))
          ));
          if (representedByManagedBridge) continue;
          usedSessionIds.add(linked.id);
          markRuntime(linked, {
            id: `tmux:${distro.name}:${pane.nativeId}`,
            kind: 'tmux',
            label: `${distro.name} · ${tmuxSession.name} · 명령창 ${pane.index}`,
            distro: distro.name,
            sessionId: tmuxSession.id,
            sessionName: tmuxSession.name,
            paneId: pane.id,
            paneNativeId: pane.nativeId,
            panePid: pane.pid,
            provider: agent.provider,
            linkAuthority: 'explicit-session-id',
            linkScore: 'explicit-session-id',
            pid: agent.pid,
            agentPid: agent.identityPid || agent.pid,
            agentProvider: agent.provider,
            agentExternalId: agent.externalId || '',
            agentArgvHash: agent.identityArgvHash || agent.argvHash || '',
            agentStartTimeTicks: agent.identityStartTimeTicks || agent.startTimeTicks || '',
            agentProcessGroupId: Number(agent.identityProcessGroupId || agent.processGroupId || 0),
            agentTerminalForegroundGroupId: Number(agent.identityTerminalForegroundGroupId
              || agent.terminalForegroundGroupId || 0),
            startedAt: agent.startedAt,
            cwd: pane.cwd,
          });
        }
      }
    }
  }

  const bridgePids = new Set((bridges || []).map(item => Number(item.pid || 0)).filter(Boolean));
  const processes = (processSnapshot && processSnapshot.processes || []).filter(item => !bridgePids.has(Number(item.pid || 0)));
  const usedProcessIds = new Set();
  for (const processInfo of processes) {
    const externalId = String(processInfo.externalId || '');
    if (!externalId) continue;
    const linked = sessions.find(session => !usedSessionIds.has(session.id)
      && session.provider === processInfo.provider
      && session.environment && session.environment.kind === processInfo.environment
      && (String(session.externalId || '') === externalId || String(session.id || '').endsWith(`:${externalId}`)));
    if (!linked) continue;
    usedProcessIds.add(processInfo.id);
    usedSessionIds.add(linked.id);
    const label = processInfo.environment === 'macos' ? 'macOS AI 프로그램' : (processInfo.environment === 'linux' ? 'Linux AI 프로그램' : 'Windows AI 프로그램');
    markRuntime(linked, { ...processInfo, kind: processInfo.environment || 'windows', label, linkScore: 'explicit-session-id' });
  }
  const pairs = [];
  for (const processInfo of processes) {
    if (usedProcessIds.has(processInfo.id)) continue;
    for (const session of sessions) {
      if (usedSessionIds.has(session.id)) continue;
      const score = runtimeLinkScore(session, processInfo, now);
      if (score > 0) pairs.push({ processInfo, session, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const pair of pairs) {
    if (usedProcessIds.has(pair.processInfo.id) || usedSessionIds.has(pair.session.id)) continue;
    usedProcessIds.add(pair.processInfo.id);
    usedSessionIds.add(pair.session.id);
    const label = pair.processInfo.environment === 'macos' ? 'macOS AI 프로그램' : (pair.processInfo.environment === 'linux' ? 'Linux AI 프로그램' : 'Windows AI 프로그램');
    markRuntime(pair.session, { ...pair.processInfo, kind: pair.processInfo.environment || 'windows', label, linkScore: Math.round(pair.score) });
  }
  for (const bridge of bridges || []) {
    if (!usedBridgeIds.has(bridge.id) && !hasForkBridgeMetadata(bridge)) {
      sessions.push(syntheticBridgeSession(bridge, now));
    }
  }
  return sessions.sort((a, b) => {
    const liveA = a.status === 'running' || a.status === 'starting' ? 1 : 0;
    const liveB = b.status === 'running' || b.status === 'starting' ? 1 : 0;
    return liveB - liveA || Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0);
  });
}

class ProcessMonitor {
  constructor(options = {}) {
    this.execFileSync = options.execFileSync || execFileSync;
    this.platform = options.platform || process.platform;
    this.scanTtlMs = options.scanTtlMs ?? DEFAULT_SCAN_TTL_MS;
    this.workerFactory = options.workerFactory || ((file, options) => new Worker(file, options));
    // Production monitors share one in-flight OS snapshot across review/activity.
    if (!asyncScans.has(this.platform)) asyncScans.set(this.platform, {});
    this.asyncScan = options.workerFactory ? {} : asyncScans.get(this.platform);
    this.lastScanAt = 0;
    this.lastSnapshot = { generatedAt: new Date().toISOString(), available: false, processes: [], error: '' };
  }

  scanAsync(force = false) {
    const cache = this.asyncScan;
    const age = Date.now() - cache.at;
    if (!force && cache.snapshot && age >= 0 && age < this.scanTtlMs) {
      this.lastSnapshot = cache.snapshot; this.lastScanAt = cache.at;
      return Promise.resolve(cache.snapshot);
    }
    if (!cache.pending) {
      cache.pending = new Promise(resolve => {
        let worker, timer, settled = false;
        const finish = snapshot => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (cache.request === request) cache.request = null;
          cache.snapshot = snapshot; cache.at = Date.now();
          resolve(snapshot);
        };
        const failed = error => finish({ generatedAt: new Date().toISOString(), available: false, processes: [], error: String(error?.message || error) });
        const request = { finish, failed };
        try {
          worker = this.scanWorker(cache);
          cache.request = request;
          timer = setTimeout(() => {
            failed(new Error('Process scan worker timed out'));
            // A stuck worker is replaced; its late answer can never be reused.
            retireScanWorker(cache, worker);
          }, 20000);
          worker.postMessage({ type: 'scan' });
        } catch (error) { failed(error); }
      }).finally(() => { cache.pending = null; });
    }
    return cache.pending.then(snapshot => {
      this.lastSnapshot = snapshot; this.lastScanAt = cache.at;
      return snapshot;
    });
  }

  // One long-lived scan worker per platform cache. Spawning a worker isolate
  // for every snapshot (about once per second while panels sync) cost CPU and
  // memory churn for the whole session. Only one scan is in flight at a time.
  scanWorker(cache) {
    if (cache.worker) return cache.worker;
    const worker = this.workerFactory(__filename, { workerData: { whiteboxProcessScan: true, persistent: true, platform: this.platform } });
    cache.worker = worker;
    worker.on('message', snapshot => { if (cache.worker === worker) cache.request?.finish(snapshot); });
    worker.on('error', error => {
      if (cache.worker !== worker) return;
      cache.worker = null; cache.request?.failed(error);
    });
    worker.on('exit', code => {
      if (cache.worker !== worker) return;
      cache.worker = null; cache.request?.failed(new Error('Process scan worker exited before reporting: ' + code));
    });
    // An idle scan worker must not keep a Node process (tests, CLIs) alive.
    // Unref after attaching listeners, which would otherwise ref it again.
    worker.unref?.();
    return worker;
  }

  dispose() { retireScanWorker(this.asyncScan, this.asyncScan.worker); }

  scan(force = false) {
    if (!force && Date.now() - this.lastScanAt < this.scanTtlMs) return this.lastSnapshot;
    this.lastScanAt = Date.now();
    try {
      let processes;
      if (this.platform === 'win32') {
        processes = selectAgentProcesses(windowsProcessRows(this.execFileSync));
      } else {
        const output = this.execFileSync('ps', ['-axo', 'pid=,ppid=,etime=,comm=,args='], { encoding: 'utf8', timeout: 8_000, maxBuffer: 2 * 1024 * 1024 });
        const environment = this.platform === 'darwin' ? 'macos' : 'linux';
        processes = selectAgentProcesses(posixProcessRows(output), { providerResolver: providerFromPosixProcess, environment });
      }
      this.lastSnapshot = { generatedAt: new Date().toISOString(), available: true, processes, error: '' };
    } catch (error) {
      this.lastSnapshot = { generatedAt: new Date().toISOString(), available: false, processes: [], error: String(error.message || error) };
    }
    return this.lastSnapshot;
  }
}

function retireScanWorker(cache, worker) {
  if (!worker) return;
  if (cache.worker === worker) cache.worker = null;
  try { Promise.resolve(worker.terminate?.()).catch(() => {}); } catch {}
}

// Terminates every shared production scan worker (app quit).
function disposeProcessScanWorkers() {
  for (const cache of asyncScans.values()) retireScanWorker(cache, cache.worker);
}

// Test monitors may provide a synchronous in-memory snapshot. Production callers
// always use the worker path and keep parsing/OS waits off Electron's main loop.
async function scanProcesses(monitor, force = false) {
  return monitor.scanAsync ? monitor.scanAsync(force) : monitor.scan(force);
}

module.exports = {
  commandLineTokens,
  scanProcesses,
  ProcessMonitor,
  disposeProcessScanWorkers,
  parseCsvRows,
  processRows,
  powershellProcessRows,
  windowsProcessRows,
  wmiDateToIso,
  providerFromWindowsProcess,
  providerFromPosixProcess,
  posixProcessRows,
  elapsedSeconds,
  selectAgentProcesses,
  restartedAs,
  markRestarted,
  processSessionExternalId,
  processInteractionMode,
  utilityProcess,
  runtimeLinkScore,
  promptFingerprint,
  bridgeLinkScore,
  forkBridgeProcessProof,
  forkBridgeBindingGuardSessionIds,
  inferredBridgeBindings,
  applyRuntimePresence,
};

// A scan worker performs one bounded read per request. A persistent worker
// stays alive between requests; a one-shot worker reports once and exits.
function workerSnapshot(platform) {
  try {
    if (platform === 'win32') return new ProcessMonitor({ platform }).scan(true);
    const output = execFileSync('ps', ['-ww', '-axo', 'pid=,ppid=,pgid=,tpgid=,stat=,etime=,comm=,args='], { encoding: 'utf8', timeout: 8000, maxBuffer: 4 * 1024 * 1024 });
    const rows = require('./terminalActivity').processTable(output);
    return { generatedAt: new Date().toISOString(), available: rows.length > 0,
      processes: selectAgentProcesses(rows, { providerResolver: row => row.provider, environment: platform === 'darwin' ? 'macos' : 'linux' }),
      activityRows: rows, error: '' };
  } catch (error) { return { generatedAt: new Date().toISOString(), available: false, processes: [], error: String(error.message || error) }; }
}
if (!isMainThread && workerData?.whiteboxProcessScan) {
  const platform = workerData.platform;
  if (workerData.persistent) parentPort.on('message', message => { if (message?.type === 'scan') parentPort.postMessage(workerSnapshot(platform)); });
  else parentPort.postMessage(workerSnapshot(platform));
}
